
import * as crypto from 'crypto';
import Client, { CasambiError } from './lib/client';
import LuminaireDevice from './drivers/luminaires/device';

const Homey = require('homey');

export default class CasambiApp extends Homey.App {
  protected clients: {
    [key: string]: Client;
  } = {};

  onInit() {
    this.log('Casambi is running...');
  }

  public translateError(error: unknown): Error {
    if (error instanceof CasambiError) {
      this.error('Casambi operation failed', {
        code: error.code,
        status: error.status,
      });

      return new Error(
        this.homey.__(`errors.${error.code}`)
      );
    }

    this.error('Unexpected Casambi operation error');

    return new Error(
      this.homey.__('errors.connection_failed')
    );
  }

  getClientForUser(
    username: string,
    password: string
  ): Client {
    const key = crypto
      .createHash('sha256')
      .update(JSON.stringify([username, password]))
      .digest('hex');

    const apiKey = Homey.env.API_KEY;

    if (
      typeof apiKey !== 'string' ||
      !apiKey.trim()
    ) {
      throw new CasambiError('api_key_missing');
    }

    if (!(key in this.clients)) {
      this.clients[key] = new Client(
        apiKey,
        username,
        password
      );

      this.log('New Casambi client created');
    }

    return this.clients[key];
  }

  async updateDeviceState(
    device: LuminaireDevice,
    state: {}
  ) {
    try {
      const settings = device.getSettings();
      const data = device.getData();

      const client = this.getClientForUser(
        settings.username,
        settings.password
      );

      await client.updateDeviceState(
        data.network_id,
        data.id,
        state
      );
    } catch (error) {
      throw this.translateError(error);
    }
  }

  async connectDevice(device: LuminaireDevice) {
    try {
      const settings = device.getSettings();
      const data = device.getData();

      const client = this.getClientForUser(
        settings.username,
        settings.password
      );

      await client.addUnitChangedHandler(
        data.network_id,
        data.id,
        device.updateState.bind(device)
      );
    } catch (error) {
      throw this.translateError(error);
    }
  }
}

module.exports = CasambiApp;
