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
