
import Homey from 'homey';
import CasambiApp from '../../app';

export default class LuminaireDevice extends Homey.Device {
  protected app?: CasambiApp;

  private deleted = false;

  private temperatureRange?: {
    min: number;
    max: number;
  };

  async onInit() {
    this.deleted = false;
    this.app = this.homey.app as unknown as CasambiApp;

    this.registerMultipleCapabilityListener(
      ['onoff', 'dim'],
      async ({ onoff, dim }) => {
        if (onoff === false) {
          await this.app!.updateDeviceState(this, {
            Dimmer: { value: 0 },
          });
        } else if (typeof dim === 'number') {
          await this.app!.updateDeviceState(this, {
            Dimmer: {
              value: Math.max(0, Math.min(1, dim)),
            },
          });
        } else if (onoff === true) {
          await this.app!.updateDeviceState(this, {
            Dimmer: { value: 1 },
          });
        }
      }
    );

    if (this.hasCapability('light_temperature')) {
      this.registerCapabilityListener(
        'light_temperature',
        async (value: number) => {
          if (!this.temperatureRange) {
            throw new Error(
              this.homey.__('errors.temperature_unavailable')
            );
          }

          const { min, max } = this.temperatureRange;
          const normalized = Math.max(
            0,
            Math.min(1, value)
          );

          const kelvin = Math.round(
            max - normalized * (max - min)
          );

          await this.app!.updateDeviceState(this, {
            ColorTemperature: {
              value: kelvin,
            },
            Colorsource: {
              source: 'TW',
            },
          });
        }
      );
    }

    try {
      await this.app.connectDevice(this);

      if (this.deleted) {
        this.app.disconnectDevice(this);
        return;
      }

      this.log('LuminaireDevice has been initialized');
    } catch (error) {
      this.error('Casambi device initialization failed');

      if (!this.deleted) {
        await this.setUnavailable(
          error instanceof Error
            ? error.message
            : this.homey.__('errors.connection_failed')
        );
      }
    }
  }

  async onAdded() {
    this.log('LuminaireDevice has been added');
  }

  async onSettings({
    oldSettings: {},
    newSettings: {},
    changedKeys: [],
  }): Promise<string | void> {
    this.log('LuminaireDevice settings were changed');
  }

  async onRenamed(name: string) {
    this.log('LuminaireDevice was renamed');
  }

  async onDeleted() {
    this.deleted = true;
    this.temperatureRange = undefined;

    if (this.app) {
      this.app.disconnectDevice(this);
    }

    this.log('LuminaireDevice resources released');
  }

  updateState(state: any) {
    if (
      this.deleted ||
      !state ||
      typeof state !== 'object'
    ) {
      return;
    }

    if (typeof state.online === 'boolean') {
      if (state.online) {
        this.setAvailable().catch(
          () => this.error('Availability update failed')
        );
      } else {
        this.setUnavailable(
          this.homey.__('errors.device_offline')
        ).catch(
          () => this.error('Availability update failed')
        );
      }
    }

    if (
      typeof state.dimLevel === 'number' &&
      Number.isFinite(state.dimLevel)
    ) {
      const dim = Math.max(
        0,
        Math.min(1, state.dimLevel)
      );

      this.setCapabilityValue(
        'onoff',
        dim > 0
      ).catch(
        () => this.error('On/off update failed')
      );

      if (dim > 0) {
        this.setCapabilityValue(
          'dim',
          dim
        ).catch(
          () => this.error('Dimmer update failed')
        );
      }
    }

    if (Array.isArray(state.controls)) {
      for (const control of state.controls) {
        if (!control || typeof control !== 'object') {
          continue;
        }

        if (
          control.type === 'CCT' ||
          control.type === 'ColorTemperature'
        ) {
          if (
            typeof control.min === 'number' &&
            typeof control.max === 'number' &&
            Number.isFinite(control.min) &&
            Number.isFinite(control.max) &&
            control.max > control.min
          ) {
            this.temperatureRange = {
              min: control.min,
              max: control.max,
            };
          }

          if (
            this.hasCapability('light_temperature') &&
            this.temperatureRange &&
            typeof control.value === 'number' &&
            Number.isFinite(control.value)
          ) {
            const { min, max } = this.temperatureRange;

            const value = Math.max(
              0,
              Math.min(
                1,
                (max - control.value) / (max - min)
              )
            );

            this.setCapabilityValue(
              'light_temperature',
              value
            ).catch(
              () => this.error('Temperature update failed')
            );
          }
        }

        if (control.type === 'Slider') {
          this.log('CASAMBI SLIDER DETECTED', {
            name: state.name,
            fixtureId: state.fixtureId,
            control,
          });
        }
      }
    }

    if (
      typeof state.status === 'string' &&
      state.status !== 'ok'
    ) {
      this.log('CASAMBI DEVICE WARNING', {
        name: state.name,
        condition: state.condition,
        status: state.status,
      });
    }
  }
}

module.exports = LuminaireDevice;
