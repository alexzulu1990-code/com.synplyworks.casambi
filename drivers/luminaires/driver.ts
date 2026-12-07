
import Homey from 'homey';
import PairSession from 'homey/lib/PairSession';
import Client, { NetworkList, NetworkState } from '../../lib/client';

export default class LuminaireDriver extends Homey.Driver {
  protected supportedTypes: {
    [type: string]: {
      capabilities: string[];
      class: string;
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

    session.setHandler('login', async (data: {
      username: string;
      password: string;
    }) => {
      username = data.username;
      password = data.password;

      client = new Client(
        Homey.env.API_KEY,
        username,
        password
      );

      return client.testCredentials();
    });

    session.setHandler('list_networks', async () =>
      client.getNetworks().then((networks: NetworkList) =>
        Object.values(Object.fromEntries(
          Object.entries(networks).map(([key, driver]) => [
            key,
            {
              ...driver,
              iconObj: {
                url: '/app/com.synplyworks.casambi/assets/network.svg',
              },
            },
          ])
        ))
      )
    );

    session.setHandler(
      'select_network_selection',
      async (data: NetworkList) => {
        networkId = data[0].id;

        return client.getNetworks().then(
          (networks: NetworkList) =>
            Object.keys(networks).includes(networkId)
        );
      }
    );

    session.setHandler('list_devices', async () => {
      await client.getNetworks();

      const state: NetworkState =
        await client.getNetworkState(networkId);

      const units = Object.entries(state.units);
      const devices = [];
      const fixtureCache = new Map<number, any>();

      this.log('===== CASAMBI DIAGNOSTIC START =====');
      this.log('Total units:', units.length);

      for (const [, unit] of units) {
        const supported =
          Object.prototype.hasOwnProperty.call(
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
          supported,
        }));

        if (unit.fixtureId) {
          try {
            if (!fixtureCache.has(unit.fixtureId)) {
              const information =
                await client.getFixtureInformation(
                  networkId,
                  unit.fixtureId
                );

              fixtureCache.set(
                unit.fixtureId,
                information
              );
            }

            const fixture =
              fixtureCache.get(unit.fixtureId);

            this.log('===== FIXTURE INFORMATION =====');

            this.log(JSON.stringify({
              device: unit.name,
              fixtureId: unit.fixtureId,
              vendor: fixture.vendor,
              model: fixture.model,
              fixtureType: fixture.type,
              controls: fixture.controls,
            }));

          } catch (error) {
            this.error(
              `Unable to retrieve fixture ${unit.fixtureId}`,
              error
            );
          }
        }

        if (!supported) {
          continue;
        }

        const capabilities = [
          ...this.supportedTypes[unit.type].capabilities,
        ];

        const fixture = fixtureCache.get(unit.fixtureId);

        if (
          Array.isArray(fixture?.controls) &&
          fixture.controls.some(
            (control: any) =>
              control.type === 'temperature' &&
              control.readonly === false
          )
        ) {
          capabilities.push('light_temperature');
        }

        this.log('Assigned capabilities:', unit.name, capabilities);


        devices.push({
          name: unit.name,
          data: {
            network_id: networkId,
            id: unit.id,
            address: unit.address,
          },
          settings: {
            username,
            password,
          },
          
capabilities,

          capabilitiesOptions: {},
          class: this.supportedTypes[unit.type].class,
        });
      }

      this.log('Compatible devices:', devices.length);
      this.log('===== CASAMBI DIAGNOSTIC END =====');

      return devices;
    });
  }
}
