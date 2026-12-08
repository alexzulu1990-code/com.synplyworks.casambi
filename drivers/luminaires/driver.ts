
import Homey from 'homey';
import PairSession from 'homey/lib/PairSession';
import Client, {
  CasambiError,
  NetworkState,
} from '../../lib/client';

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

  private translateError(error: unknown): Error {
    if (error instanceof CasambiError) {
      this.error('Casambi pairing error', {
        code: error.code,
        status: error.status,
      });

      return new Error(
        this.homey.__(`errors.${error.code}`)
      );
    }

    this.error('Unexpected Casambi pairing error');

    return new Error(
      this.homey.__('errors.connection_failed')
    );
  }

  async onPair(session: PairSession) {
    let username = '';
    let password = '';
    let networkId = '';

    let client: Client | undefined;

    const requireClient = (): Client => {
      if (!client) {
        throw new CasambiError(
          'authentication_failed'
        );
      }

      return client;
    };

    session.setHandler('login', async (data: {
      username: string;
      password: string;
    }) => {
      try {
        client = undefined;
        networkId = '';

        username = data.username.trim();
        password = data.password;

        if (!username || !password) {
          throw new CasambiError(
            'invalid_credentials'
          );
        }

        const apiKey = Homey.env.API_KEY;

        if (
          typeof apiKey !== 'string' ||
          !apiKey.trim()
        ) {
          throw new CasambiError(
            'api_key_missing'
          );
        }

        const candidate = new Client(
          apiKey,
          username,
          password
        );

        await candidate.getNetworks();

        client = candidate;

        this.log('Casambi pairing authentication succeeded');

        return true;
      } catch (error) {
        throw this.translateError(error);
      }
    });

    session.setHandler(
      'list_networks',
      async () => {
        try {
          const networks =
            await requireClient().getNetworks();

          return Object.values(networks).map(
            (network) => ({
              id: network.id,
              name: network.name,
              iconObj: {
                url: '/app/com.synplyworks.casambi/assets/network.svg',
              },
            })
          );
        } catch (error) {
          throw this.translateError(error);
        }
      }
    );

    session.setHandler(
      'select_network_selection',
      async (data: Array<{ id: string }>) => {
        try {
          networkId = '';

          if (
            !Array.isArray(data) ||
            !data[0]?.id
          ) {
            return false;
          }

          const networks =
            await requireClient().getNetworks();

          const selectedId = data[0].id;

          if (
            !Object.prototype.hasOwnProperty.call(
              networks,
              selectedId
            )
          ) {
            return false;
          }

          networkId = selectedId;

          return true;
        } catch (error) {
          throw this.translateError(error);
        }
      }
    );

    session.setHandler('list_devices', async () => {
      try {
        const activeClient = requireClient();

        if (!networkId) {
          throw new CasambiError(
            'network_not_found'
          );
        }

        const state: NetworkState =
          await activeClient.getNetworkState(networkId);

        const units = Object.entries(state.units);
        const devices = [];
        const fixtureCache = new Map<number, any>();
        const unsupportedTypes = new Set<string>();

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
                  await activeClient.getFixtureInformation(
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
                vendor: fixture?.vendor,
                model: fixture?.model,
                fixtureType: fixture?.type,
                controls: fixture?.controls,
              }));

            } catch (error) {
              if (error instanceof CasambiError) {
                this.error('Casambi fixture lookup failed', {
                  fixtureId: unit.fixtureId,
                  code: error.code,
                  status: error.status,
                });
              } else {
                this.error(
                  `Unable to retrieve fixture ${unit.fixtureId}`
                );
              }
            }
          }

          if (!supported) {
            unsupportedTypes.add(unit.type);

            this.log('Unsupported Casambi unit', {
              name: unit.name,
              type: unit.type,
              fixtureId: unit.fixtureId,
            });

            continue;
          }

          const capabilities = [
            ...this.supportedTypes[unit.type].capabilities,
          ];

          const fixture =
            fixtureCache.get(unit.fixtureId);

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

          this.log(
            'Assigned capabilities:',
            unit.name,
            capabilities
          );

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

        this.log('===== CASAMBI DIAGNOSTIC SUMMARY =====');
        this.log('Total units:', units.length);
        this.log('Compatible devices:', devices.length);
        this.log(
          'Unsupported units:',
          units.length - devices.length
        );
        this.log(
          'Unsupported types:',
          Array.from(unsupportedTypes)
        );
        this.log('===== CASAMBI DIAGNOSTIC END =====');

        return devices;

      } catch (error) {
        throw this.translateError(error);
      }
    });
  }
}
