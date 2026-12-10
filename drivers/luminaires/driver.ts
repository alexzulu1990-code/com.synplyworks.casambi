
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

  private normalizeUnitId(value: unknown): number | undefined {
    if (
      typeof value !== 'number' &&
      typeof value !== 'string'
    ) {
      return undefined;
    }

    if (
      typeof value === 'string' &&
      !/^\d+$/.test(value.trim())
    ) {
      return undefined;
    }

    const id = Number(value);

    if (!Number.isSafeInteger(id) || id < 0) {
      return undefined;
    }

    return id;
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
        client?.dispose();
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

        try {
          await candidate.getNetworks();
          client = candidate;
        } catch (error) {
          candidate.dispose();
          throw error;
        }

        this.log(
          'Casambi pairing authentication succeeded'
        );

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

        type Inventory = Awaited<
          ReturnType<Client['getNetworkUnits']>
        >;

        type DiscoveryUnit = Inventory[string] & {
          online?: boolean;
          controls?: unknown;
        };

        let inventory: Inventory = {};
        let stateUnits: NetworkState['units'] = {};

        let inventoryAvailable = false;
        let stateAvailable = false;

        let inventoryError: unknown;
        let stateError: unknown;

        this.log(
          '===== CASAMBI DISCOVERY START ====='
        );

        try {
          inventory =
            await activeClient.getNetworkUnits(
              networkId
            );

          inventoryAvailable = true;

          this.log(
            'Inventory units:',
            Object.keys(inventory).length
          );
        } catch (error) {
          inventoryError = error;

          this.error(
            'Casambi inventory lookup failed',
            error instanceof CasambiError
              ? {
                  code: error.code,
                  status: error.status,
                }
              : {}
          );
        }

        try {
          const state =
            await activeClient.getNetworkState(
              networkId
            );

          stateUnits = state.units || {};
          stateAvailable = true;

          this.log(
            'State units:',
            Object.keys(stateUnits).length
          );
        } catch (error) {
          stateError = error;

          this.error(
            'Casambi network state lookup failed',
            error instanceof CasambiError
              ? {
                  code: error.code,
                  status: error.status,
                }
              : {}
          );
        }

        if (!inventoryAvailable && !stateAvailable) {
          throw (
            stateError ||
            inventoryError ||
            new CasambiError('network_state_failed')
          );
        }

        const mergedUnits =
          new Map<number, DiscoveryUnit>();

        const inventoryIds = new Set<number>();
        const stateIds = new Set<number>();

        for (const unit of Object.values(inventory)) {
          if (!unit) {
            continue;
          }

          const id = this.normalizeUnitId(unit.id);

          if (id === undefined) {
            continue;
          }

          inventoryIds.add(id);

          mergedUnits.set(id, {
            ...unit,
            id,
          });
        }

        for (const unit of Object.values(stateUnits)) {
          if (!unit) {
            continue;
          }

          const id = this.normalizeUnitId(unit.id);

          if (id === undefined) {
            continue;
          }

          stateIds.add(id);

          const existing =
            mergedUnits.get(id);

          mergedUnits.set(id, {
            ...existing,
            ...unit,
            id,
          });
        }

        const units =
          Array.from(mergedUnits.values());

        const devices = [];
        const fixtureCache = new Map<number, any>();
        const unsupportedTypes = new Set<string>();

        this.log(
          'Total unique units:',
          units.length
        );

        for (const unit of units) {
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
            inInventory: inventoryIds.has(unit.id),
            inState: stateIds.has(unit.id),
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

              this.log(
                '===== FIXTURE INFORMATION ====='
              );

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
                this.error(
                  'Casambi fixture lookup failed',
                  {
                    fixtureId: unit.fixtureId,
                    code: error.code,
                    status: error.status,
                  }
                );
              } else {
                this.error(
                  `Unable to retrieve fixture ${unit.fixtureId}`
                );
              }
            }
          }

          if (!supported) {
            unsupportedTypes.add(unit.type);

            this.log(
              'Unsupported Casambi unit',
              {
                name: unit.name,
                type: unit.type,
                fixtureId: unit.fixtureId,
              }
            );

            continue;
          }

          const capabilities = [
            ...this.supportedTypes[unit.type].capabilities,
          ];

          const fixture =
            fixtureCache.get(unit.fixtureId);

          const controls = Array.isArray(fixture?.controls)
            ? fixture.controls
            : fixture?.controls && typeof fixture.controls === 'object'
              ? [fixture.controls]
              : [];

          for (const control of controls) {
            if (!control || typeof control.type !== 'string') {
              continue;
            }

            const type = control.type.toLowerCase();
            let capability: string | undefined;

            if (control.readonly === false) {
              if (type === 'temperature') capability = 'light_temperature';
              if (type === 'vertical') capability = 'light_vertical';
            } else if (control.readonly === true) {
              if (type === 'ambienttemperature') capability = 'measure_temperature';
              if (type === 'overheat') capability = 'alarm_overheat';
              if (type === 'ballastfailure') capability = 'alarm_ballast_failure';
            }

            if (capability && !capabilities.includes(capability)) {
              capabilities.push(capability);
            }
          }

          this.log(
            'Assigned capabilities:',
            unit.name,
            capabilities
          );

          devices.push({
            name: unit.name || `Casambi ${unit.id}`,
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

        this.log(
          '===== CASAMBI DISCOVERY SUMMARY ====='
        );

        this.log(
          'Inventory available:',
          inventoryAvailable
        );

        this.log(
          'Network state available:',
          stateAvailable
        );

        this.log(
          'Inventory units:',
          Object.keys(inventory).length
        );

        this.log(
          'State units:',
          Object.keys(stateUnits).length
        );

        this.log(
          'Total unique units:',
          units.length
        );

        this.log(
          'Compatible devices:',
          devices.length
        );

        this.log(
          'Unsupported units:',
          units.length - devices.length
        );

        this.log(
          'Unsupported types:',
          Array.from(unsupportedTypes)
        );

        this.log(
          '===== CASAMBI DISCOVERY END ====='
        );

        return devices;

      } catch (error) {
        throw this.translateError(error);
      }
    });
  }
}
