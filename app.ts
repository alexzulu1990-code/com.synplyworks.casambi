
import * as crypto from 'crypto';
import Client from './lib/client';
import LuminaireDevice from './drivers/luminaires/device';

const Homey = require('homey');

export default class CasambiApp extends Homey.App {
  protected clients: {
    [key: string]: Client;
  } = {};

  onInit() {
    this.log('Casambi is running...');
  }

  getClientForUser(
    username: string,
    password: string
  ): Client {
    const key = crypto
      .createHash('sha256')
      .update(JSON.stringify([username, password]))
      .digest('hex');

    if (!Homey.env.API_KEY) {
      throw new Error(
        this.homey.__('errors.api_key_missing')
      );
    }

    if (!(key in this.clients)) {
      this.clients[key] = new Client(
        Homey.env.API_KEY,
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
  }

  async connectDevice(device: LuminaireDevice) {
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
  }
}

module.exports = CasambiApp;
