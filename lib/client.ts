import fetch, { HeaderInit } from 'node-fetch';
import WebSocket from 'ws';
import LuminaireDevice from '../drivers/luminaires/device';

export const BASE_URL = 'https://door.casambi.com/v1';

export type CasambiErrorCode =
  | 'authentication_failed'
  | 'invalid_credentials'
  | 'api_key_missing'
  | 'network_not_found'
  | 'network_state_failed'
  | 'websocket_disconnected'
  | 'device_offline'
  | 'temperature_unavailable'
  | 'fixture_failed'
  | 'command_failed'
  | 'connection_failed';

export class CasambiError extends Error {
  constructor(
    public readonly code: CasambiErrorCode,
    public readonly status?: number
  ) {
    super(
      status === undefined
        ? code
        : `${code}: HTTP ${status}`
    );

    this.name = 'CasambiError';
  }
}

export interface Network {
  id: string;
  mac: string;
  name: string;
  type: string;
  grade: string;
  sessionId: string;
}

export interface NetworkList {
  [id: string]: Network;
}

export interface CasambiScene {
  name: string;
  id: number;
  position: number;
  icon: number;
  color: string;
  type: string;
  hidden: boolean;
  units: { [key: string]: { id: number } };
}

export interface CasambiSceneList {
  [key: string]: CasambiScene;
}

interface SocketStates {
  [id: string]: WebSocket;
}

export interface Device {
  id: string;
  name: string;
  on: boolean;
  online: boolean;
  condition: number;
  activeSceneId: number;
  address: string;
  image: string;
  firmwareVersion: string;
  position: number;
  fixtureId: number;
  groupId: number;
  type: string;
}

interface Devices {
  [id: string]: Device;
}

export interface NetworkState {
  id: string;
  grade: string;
  address: string;
  name: string;
  type: string;
  timezone: string;
  gateway: any;
  units: Devices;
  groups: Array<any>;
  scenes: Array<any>;
  dimLevel: string;
  activeScenes: Array<any>;
}

interface Dictionary {
  [key: string]: string | boolean | number;
}

interface UnitChangedHandler {
  (state: any): void;
}

interface UnitChangedHandlerId {
  deviceId: number;
  unitChangedCallback: UnitChangedHandler;
}

interface UnitChangedHandlerNetworkList {
  [key: string]: Array<UnitChangedHandlerId>;
}

export default class Client {
  protected token: string;
  protected username: string;
  protected password: string;
  protected networks?: NetworkList;
  protected wire = 1;
  protected sockets: SocketStates = {};
  protected disposed = false;
  private sceneReadyWires = new Set<string>();
  private reconnectAttempts: { [key: string]: number } = {};
  protected pingTimers: {
    [key: string]: ReturnType<typeof setInterval>;
  } = {};

  protected headers: Dictionary = {
    'Content-Type': 'application/json',
  };

  protected loginPromise?: Promise<NetworkList>;

  protected reconnectTimers: {
    [key: string]: ReturnType<typeof setTimeout>;
  } = {};

  protected unitChangedNetworkCallbacks:
    UnitChangedHandlerNetworkList = {};

  protected connectedDevices: {
    [key: string]: LuminaireDevice;
  } = {};

  constructor(
    token: string,
    username: string,
    password: string
  ) {
    if (!token || !token.trim()) {
      throw new CasambiError('api_key_missing');
    }

    this.token = token;
    this.username = username;
    this.password = password;

    this.headers['X-Casambi-Key'] = token;
  }

  private async request(
    url: string,
    options: Parameters<typeof fetch>[1]
  ) {
    try {
      return await fetch(url, options);
    } catch {
      throw new CasambiError('connection_failed');
    }
  }

  async testCredentials(): Promise<boolean> {
    try {
      return !!(await this.getNetworks());
    } catch (error) {
      if (error instanceof CasambiError) {
        console.log('Casambi login failed', {
          code: error.code,
          status: error.status,
        });
      }

      return false;
    }
  }

  async getNetworks(): Promise<NetworkList> {
    if (this.disposed) {
      throw new CasambiError('connection_failed');
    }
    if (!this.networks) {
      await this.login();
    }

    if (!this.networks) {
      throw new CasambiError(
        'authentication_failed'
      );
    }

    return this.networks;
  }

  async getNetwork(networkId: string): Promise<Network> {
    const networks = await this.getNetworks();
    const network = networks[networkId];

    if (!network) {
      throw new CasambiError('network_not_found');
    }

    return network;
  }

  async getNetworkUnits(networkId: string): Promise<{
    [id: string]: {
      id: number;
      name: string;
      address: string;
      fixtureId: number;
      firmwareVersion: string;
      groupId: number;
      position: number;
      type: string;
      image?: string;
    };
  }> {
    const network = await this.getNetwork(networkId);
    const response = await this.request(
      `${BASE_URL}/networks/${encodeURIComponent(networkId)}/units`,
      {
        method: 'GET',
        headers: {
          ...this.headers,
          'X-Casambi-Session': network.sessionId,
        },
      }
    );

    if (!response.ok) {
      throw new CasambiError('network_state_failed', response.status);
    }

    const units = await response.json();
    if (!units || typeof units !== 'object' || Array.isArray(units)) {
      throw new CasambiError('network_state_failed');
    }
    return units;
  }

  async getNetworkScenes(networkId: string): Promise<CasambiSceneList> {
    const network = await this.getNetwork(networkId);
    const response = await this.request(
      `${BASE_URL}/networks/${encodeURIComponent(networkId)}/scenes`,
      {
        method: 'GET',
        headers: {
          ...this.headers,
          'X-Casambi-Session': network.sessionId,
        },
      }
    );

    if (!response.ok) {
      throw new CasambiError('network_state_failed', response.status);
    }

    const scenes: unknown = await response.json();
    if (!scenes || typeof scenes !== 'object' || Array.isArray(scenes)) {
      throw new CasambiError('network_state_failed');
    }

    const ids = new Set<number>();
    for (const value of Object.values(scenes)) {
      if (!value || typeof value !== 'object' ||
          !Number.isSafeInteger(value.id) || value.id < 0 ||
          typeof value.name !== 'string' || ids.has(value.id)) {
        throw new CasambiError('network_state_failed');
      }
      ids.add(value.id);
    }
    return scenes as CasambiSceneList;
  }

  async getNetworkState(
    networkId: string
  ): Promise<NetworkState> {
    const network = await this.getNetwork(networkId);

    const response = await this.request(
      `${BASE_URL}/networks/${networkId}/state`,
      {
        method: 'GET',
        headers: {
          ...this.headers,
          'X-Casambi-Session': network.sessionId,
        },
      }
    );

    if (!response.ok) {
      throw new CasambiError(
        'network_state_failed',
        response.status
      );
    }

    return (await response.json()) as NetworkState;
  }

  async getFixtureInformation(
    networkId: string,
    fixtureId: number
  ): Promise<any> {
    const network = await this.getNetwork(networkId);

    const response = await this.request(
      `${BASE_URL}/fixtures/${fixtureId}`,
      {
        method: 'GET',
        headers: {
          ...this.headers,
          'X-Casambi-Session': network.sessionId,
        },
      }
    );

    if (!response.ok) {
      console.log('Casambi fixture request failed', {
        fixtureId,
        status: response.status,
      });

      throw new CasambiError(
        'fixture_failed',
        response.status
      );
    }

    return await response.json();
  }

  async addUnitChangedHandler(
    networkId: string,
    deviceId: number,
    unitChangedCallback: UnitChangedHandler
  ) {
    const network = await this.getNetwork(networkId);
    const sessionKey = `${network.id}-${network.sessionId}`;

    if (this.disposed) {
      throw new CasambiError('connection_failed');
    }
    if (!this.unitChangedNetworkCallbacks[sessionKey]) {
      this.unitChangedNetworkCallbacks[sessionKey] = [];
    }

    this.unitChangedNetworkCallbacks[sessionKey] =
      this.unitChangedNetworkCallbacks[sessionKey].filter(
        (handler) =>
          String(handler.deviceId) !== String(deviceId)
      );

    this.unitChangedNetworkCallbacks[sessionKey].push({
      deviceId,
      unitChangedCallback,
    });

    this.getSocket(network);
  }

  public removeUnitChangedHandler(
    networkId: string,
    deviceId: number
  ): void {
    const network = this.networks?.[networkId];
    if (!network) return;
    const sessionKey = `${network.id}-${network.sessionId}`;
    const callbacks = this.unitChangedNetworkCallbacks[sessionKey] || [];
    const remaining = callbacks.filter(
      (handler) => String(handler.deviceId) !== String(deviceId)
    );
    if (remaining.length > 0) {
      this.unitChangedNetworkCallbacks[sessionKey] = remaining;
    } else {
      delete this.unitChangedNetworkCallbacks[sessionKey];
      this.closeSocket(sessionKey);
    }
  }

  private closeSocket(sessionKey: string): void {
    this.sceneReadyWires.delete(sessionKey);
    delete this.reconnectAttempts[sessionKey];
    const reconnectTimer = this.reconnectTimers[sessionKey];
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      delete this.reconnectTimers[sessionKey];
    }
    const pingTimer = this.pingTimers[sessionKey];
    if (pingTimer) {
      clearInterval(pingTimer);
      delete this.pingTimers[sessionKey];
    }
    const socket = this.sockets[sessionKey];
    delete this.sockets[sessionKey];
    if (socket && socket.readyState !== WebSocket.CLOSED) {
      socket.terminate();
    }
  }

  public dispose(): void {
    this.disposed = true;
    const sessionKeys = new Set([
      ...Object.keys(this.sockets),
      ...Object.keys(this.reconnectTimers),
      ...Object.keys(this.pingTimers),
    ]);
    for (const sessionKey of sessionKeys) {
      this.closeSocket(sessionKey);
    }
    this.sceneReadyWires.clear();
    this.reconnectAttempts = {};
    this.unitChangedNetworkCallbacks = {};
    this.connectedDevices = {};
    this.networks = undefined;
    console.log('Casambi client resources released');
  }

  async updateDeviceState(
    networkId: string,
    deviceId: number,
    targetControls: {}
  ) {
    const network = await this.getNetwork(networkId);
    const socket = this.getSocket(network);

    if (socket.readyState !== WebSocket.OPEN) {
      throw new CasambiError(
        'websocket_disconnected'
      );
    }

    const data = JSON.stringify({
      wire: this.wire,
      method: 'controlUnit',
      id: deviceId,
      targetControls,
    });

    await new Promise<void>((resolve, reject) => {
      socket.send(data, (error) => {
        if (error) {
          reject(new CasambiError('command_failed'));
        } else {
          resolve();
        }
      });
    });
  }

  async controlScene(
    networkId: string,
    sceneId: number,
    level: number
  ): Promise<void> {
    if (!Number.isSafeInteger(sceneId) || sceneId < 0 ||
        !Number.isFinite(level) || level < 0 || level > 1) {
      throw new CasambiError('command_failed');
    }

    const network = await this.getNetwork(networkId);
    const sessionKey = `${network.id}-${network.sessionId}`;
    const socket = this.sockets[sessionKey];

    // Reuse an existing connection; do not send while opening a wire.
    if (!socket || socket.readyState !== WebSocket.OPEN ||
        !this.sceneReadyWires.has(sessionKey)) {
      throw new CasambiError('websocket_disconnected');
    }

    const data = JSON.stringify({
      wire: this.wire,
      method: 'controlScene',
      id: sceneId,
      level,
    });

    // A successful send is not confirmation of physical execution.
    await new Promise<void>((resolve, reject) => {
      socket.send(data, (error) => {
        if (error) reject(new CasambiError('command_failed'));
        else resolve();
      });
    });
  }

  protected getSocket(network: Network): WebSocket {
    if (this.disposed) {
      throw new CasambiError('connection_failed');
    }
    const sessionKey = `${network.id}-${network.sessionId}`;

    if (this.sockets[sessionKey]) {
      return this.sockets[sessionKey];
    }

    if (this.reconnectTimers[sessionKey]) {
      clearTimeout(this.reconnectTimers[sessionKey]);
      delete this.reconnectTimers[sessionKey];
    }

    console.log('Opening Casambi WebSocket');

    const socket = new WebSocket(
      'wss://door.casambi.com/v1/bridge/',
      this.token
    );

    this.sockets[sessionKey] = socket;

    const timer = setInterval(() => {
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(
          JSON.stringify({
            method: 'ping',
            wire: this.wire,
          }),
          (error) => {
            if (error) {
              console.log('Casambi ping failed');
            }
          }
        );
      }
    }, 4 * 60 * 1000);

    this.pingTimers[sessionKey] = timer;

    const reconnect = () => {
      clearInterval(timer);
      if (this.pingTimers[sessionKey] === timer) {
        delete this.pingTimers[sessionKey];
      }

      if (this.sockets[sessionKey] !== socket) {
        return;
      }

      this.sceneReadyWires.delete(sessionKey);
      delete this.sockets[sessionKey];

      if (socket.readyState !== WebSocket.CLOSED) {
        socket.terminate();
      }

      if (this.reconnectTimers[sessionKey]) {
        return;
      }

      if (this.disposed ||
          !this.unitChangedNetworkCallbacks[sessionKey]?.length) {
        return;
      }

      const attempt = Math.min(
        (this.reconnectAttempts[sessionKey] || 0) + 1, 7
      );
      this.reconnectAttempts[sessionKey] = attempt;
      const delay = Math.min(5000 * Math.pow(2, attempt - 1), 300000);
      console.log('Casambi reconnect scheduled', { delay });

      this.reconnectTimers[sessionKey] = setTimeout(() => {
        delete this.reconnectTimers[sessionKey];

        if (!this.disposed && !this.sockets[sessionKey] &&
            this.unitChangedNetworkCallbacks[sessionKey]?.length) {
          try {
            this.getSocket(network);
          } catch {
            console.log('Casambi reconnect initialization failed');
          }
        }
      }, delay);
    };

    socket.on('open', () => {
      const message = JSON.stringify({
        method: 'open',
        id: network.id,
        session: network.sessionId,
        ref: 'REFERENCE-ID',
        wire: this.wire,
        type: 1,
      });

      socket.send(message, (error) => {
        if (error) {
          reconnect();
        }
      });
    });

    socket.onmessage = (event: WebSocket.MessageEvent) => {
      try {
        if (this.disposed || this.sockets[sessionKey] !== socket) {
          return;
        }
        const data = JSON.parse(event.data.toString());

        if (data.wireStatus === 'openWireSucceed' && data.wire === this.wire) {
          this.sceneReadyWires.add(sessionKey);
        } else if (['invalidSession', 'keyAuthenticateFailed', 'keyAuthorizeFailed', 'tooManyWires'].includes(data.wireStatus)) {
          this.sceneReadyWires.delete(sessionKey);
        }

        if (data.method === 'unitChanged') {
          delete this.reconnectAttempts[sessionKey];
          const callbacks =
            this.unitChangedNetworkCallbacks[sessionKey] || [];

          callbacks.forEach(
            ({ deviceId, unitChangedCallback }) => {
              if (String(deviceId) === String(data.id)) {
                try {
                  unitChangedCallback(data);
                } catch {
                  console.log(
                    'Casambi device state update failed'
                  );
                }
              }
            }
          );
        } else if (data.method === 'networkUpdated') {
          console.log('Casambi network updated');
        } else if (data.method === 'peerChanged') {
          console.log('Casambi peer state changed');
        }
      } catch {
        console.log('Invalid Casambi WebSocket message');
      }
    };

    socket.on('error', () => {
      console.log('Casambi WebSocket error');
      reconnect();
    });

    socket.on('close', () => {
      console.log('Casambi WebSocket closed');
      reconnect();
    });

    return socket;
  }

  protected isAuthenticated = (): boolean => {
    return !!this.networks;
  };

  protected async login(): Promise<NetworkList> {
    if (this.loginPromise) {
      return this.loginPromise;
    }

    this.loginPromise = this.performLogin();

    try {
      return await this.loginPromise;
    } finally {
      this.loginPromise = undefined;
    }
  }

  private async performLogin(): Promise<NetworkList> {
    delete this.headers['X-Casambi-Session'];

    const response = await this.request(
      `${BASE_URL}/networks/session`,
      {
        method: 'POST',
        body: JSON.stringify({
          email: this.username,
          password: this.password,
        }),
        headers: this.headers as HeaderInit,
      }
    );

    if (!response.ok) {
      throw new CasambiError(
        'authentication_failed',
        response.status
      );
    }

    const networks = (await response.json()) as NetworkList;
    if (this.disposed) {
      throw new CasambiError('connection_failed');
    }
    this.networks = networks;

    console.log('Casambi authentication succeeded');

    return this.networks;
  }
}
