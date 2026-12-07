
import fetch, { HeaderInit } from 'node-fetch';
import WebSocket from 'ws';
import LuminaireDevice from '../drivers/luminaires/device';

export const BASE_URL = 'https://door.casambi.com/v1';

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
    this.token = token;
    this.username = username;
    this.password = password;

    this.headers['X-Casambi-Key'] = token;
  }

  async testCredentials(): Promise<boolean> {
    try {
      return !!(await this.getNetworks());
    } catch {
      return false;
    }
  }

  async getNetworks(): Promise<NetworkList> {
    if (!this.networks) {
      await this.login();
    }

    if (!this.networks) {
      throw new Error('Casambi authentication failed');
    }

    return this.networks;
  }

  async getNetwork(networkId: string): Promise<Network> {
    const networks = await this.getNetworks();
    const network = networks[networkId];

    if (!network) {
      throw new Error('Casambi network not found');
    }

    return network;
  }

  async getNetworkState(
    networkId: string
  ): Promise<NetworkState> {
    const network = await this.getNetwork(networkId);

    const response = await fetch(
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
      throw new Error(
        `Casambi network state failed: HTTP ${response.status}`
      );
    }

    return (await response.json()) as NetworkState;
  }

  async getFixtureInformation(
    networkId: string,
    fixtureId: number
  ): Promise<any> {
    const network = await this.getNetwork(networkId);

    const response = await fetch(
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
      throw new Error(
        `Fixture ${fixtureId} request failed: HTTP ${response.status}`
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

  async updateDeviceState(
    networkId: string,
    deviceId: number,
    targetControls: {}
  ) {
    const network = await this.getNetwork(networkId);
    const socket = this.getSocket(network);

    if (socket.readyState !== WebSocket.OPEN) {
      throw new Error(
        'Casambi WebSocket is not connected. Please retry.'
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
          reject(error);
        } else {
          resolve();
        }
      });
    });
  }

  protected getSocket(network: Network): WebSocket {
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

    const reconnect = () => {
      clearInterval(timer);

      if (this.sockets[sessionKey] !== socket) {
        return;
      }

      delete this.sockets[sessionKey];

      if (socket.readyState !== WebSocket.CLOSED) {
        socket.terminate();
      }

      if (this.reconnectTimers[sessionKey]) {
        return;
      }

      console.log('Casambi reconnect scheduled');

      this.reconnectTimers[sessionKey] = setTimeout(() => {
        delete this.reconnectTimers[sessionKey];

        if (!this.sockets[sessionKey]) {
          this.getSocket(network);
        }
      }, 5000);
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
        const data = JSON.parse(event.data.toString());

        if (data.method === 'unitChanged') {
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

    const response = await fetch(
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
      throw new Error(
        `Casambi authentication failed: HTTP ${response.status}`
      );
    }

    this.networks =
      (await response.json()) as NetworkList;

    console.log('Casambi authentication succeeded');

    return this.networks;
  }
}
