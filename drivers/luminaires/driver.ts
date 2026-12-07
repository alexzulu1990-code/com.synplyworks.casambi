
import Homey from 'homey';
import PairSession from 'homey/lib/PairSession';
import Client, { NetworkList, NetworkState } from '../../lib/client';

export default class LuminaireDriver extends Homey.Driver {
  protected supportedTypes: {
    [type: string]: {
      capabilities: string[];
      class: string
    }
  } = {};

  async onInit() {
    this.log('Casambi-LuminaireDriver has been initialized');

    this.supportedTypes = {
      Luminaire: {
        class: 'light',
        capabilities: ['onoff', 'dim'],
      },
      Driver: {
        class: 'light',
        capabilities: ['onoff', 'dim'],
      },
    };
  }

  async onPair(session: PairSession) {
    let username = '';
    let password = '';
    let networkId = '';

    let client: Client;

    session.setHandler('login', async (data: { username: string, password: string }) => {
      username = data.username;
      password = data.password;

      client = new Client(Homey.env.API_KEY, username, password);

      return client.testCredentials();
    });

    session.setHandler('list_networks', async () => client.getNetworks().then((networks: NetworkList) => Object.values(Object.fromEntries(
      Object.entries(networks).map(([key, driver]) => [key, {
        ...driver,
        iconObj: { url: '/app/com.synplyworks.casambi/assets/network.svg' },
      }]),
    ))));

    session.setHandler('select_network_selection', async (data: NetworkList) => {
      networkId = data[0].id;

      return client.getNetworks()
        .then((networks: NetworkList) => Object.keys(networks).includes(networkId));
    });

    session.setHandler('list_devices', async () => client.getNetworks().then((networks: NetworkList) => client.getNetworkState(networkId).then((state: NetworkState) => {

      const units = Object.entries(state.units);

      this.log('===== CASAMBI DIAGNOSTIC START =====');
      this.log('Total units:', units.length);

      units.forEach(([key, unit]) => {
        const supported = Object.prototype.hasOwnProperty.call(
          this.supportedTypes,
          unit.type
        );

        this.log(JSON.stringify({
          id: unit.id,
          name: unit.name,
          type: unit.type,
          fixtureId: unit.fixtureId,
          online: unit.online,
          firmwareVersion: unit.firmwareVersion,
          supported: supported
        }));
      });

      this.log('===== CASAMBI DIAGNOSTIC END =====');

      type CasambiType = keyof typeof this.supportedTypes;

      return Object.values(Object.fromEntries(
        units
          .filter(([key, driver]) =>
            Object.prototype.hasOwnProperty.call(
              this.supportedTypes,
              driver.type
            )
          )
          .map(([key, driver]) => [key, {
            name: driver.name,
            data: {
              network_id: networkId,
              id: driver.id,
              address: driver.address,
            },
            settings: {
              username,
              password,
            },
            capabilities: this.supportedTypes[driver.type as CasambiType].capabilities,
            capabilitiesOptions: {},
            class: this.supportedTypes[driver.type as CasambiType].class,
          }]),
      ));
    })));
  }
}

module.exports = LuminaireDriver;

