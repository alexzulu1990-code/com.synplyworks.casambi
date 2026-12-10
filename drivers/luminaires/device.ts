
import Homey from 'homey';
import CasambiApp from '../../app';

export default class LuminaireDevice extends Homey.Device {
  protected app?: CasambiApp;

  private deleted = false;

  private temperatureRange?: {
    min: number;
    max: number;
  };

  private flattenControls(
    controls: unknown
  ): Record<string, any>[] {
    const result: Record<string, any>[] = [];

    const visit = (item: unknown): void => {
      if (Array.isArray(item)) {
        for (const child of item) {
          visit(child);
        }
        return;
      }

      if (
        item &&
        typeof item === 'object'
      ) {
        const control =
          item as Record<string, any>;

        if (typeof control.type === 'string') {
          result.push(control);
        }
      }
    };

    visit(controls);

    return result;
  }

  private isFiniteNumber(
    value: unknown
  ): value is number {
    return (
      typeof value === 'number' &&
      Number.isFinite(value)
    );
  }

  private clamp(value: number): number {
    return Math.max(0, Math.min(1, value));
  }

  async onInit() {
    this.deleted = false;
    this.temperatureRange = undefined;

    this.app =
      this.homey.app as unknown as CasambiApp;

    this.registerMultipleCapabilityListener(
      ['onoff', 'dim'],
      async ({ onoff, dim }) => {
        if (onoff === false) {
          await this.app!.updateDeviceState(this, {
            Dimmer: { value: 0 },
          });
        } else if (this.isFiniteNumber(dim)) {
          await this.app!.updateDeviceState(this, {
            Dimmer: {
              value: this.clamp(dim),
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
          if (
            !this.temperatureRange ||
            !this.isFiniteNumber(value)
          ) {
            throw new Error(
              this.homey.__(
                'errors.temperature_unavailable'
              )
            );
          }

          const { min, max } =
            this.temperatureRange;

          const normalized = this.clamp(value);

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

    if (this.hasCapability('light_vertical')) {
      this.registerCapabilityListener('light_vertical', async (value: number) => {
        if (!this.isFiniteNumber(value)) {
          throw new Error('Invalid vertical light value');
        }
        await this.app!.updateDeviceState(this, {
          Vertical: { value: this.clamp(value) },
        });
      });
    }

    try {
      await this.app.connectDevice(this);

      if (this.deleted) {
        this.app.disconnectDevice(this);
        return;
      }

      this.log(
        'LuminaireDevice has been initialized'
      );
    } catch (error) {
      this.error(
        'Casambi device initialization failed'
      );

      if (!this.deleted) {
        await this.setUnavailable(
          error instanceof Error
            ? error.message
            : this.homey.__(
                'errors.connection_failed'
              )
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
    this.log(
      'LuminaireDevice settings were changed'
    );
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

    this.log(
      'LuminaireDevice resources released'
    );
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
          () => this.error(
            'Availability update failed'
          )
        );
      } else {
        this.setUnavailable(
          this.homey.__('errors.device_offline')
        ).catch(
          () => this.error(
            'Availability update failed'
          )
        );
      }
    }

    const controls =
      this.flattenControls(state.controls);

    let dimLevel: number | undefined;

    if (this.isFiniteNumber(state.dimLevel)) {
      dimLevel = this.clamp(state.dimLevel);
    } else {
      const dimmers = controls.filter(
        (control) =>
          control.type === 'Dimmer' &&
          this.isFiniteNumber(control.value)
      );

      if (dimmers.length === 1) {
        dimLevel = this.clamp(dimmers[0].value);
      }
    }

    if (dimLevel !== undefined) {
      if (this.hasCapability('onoff')) {
        this.setCapabilityValue(
          'onoff',
          dimLevel > 0
        ).catch(
          () => this.error(
            'On/off update failed'
          )
        );
      }

      if (
        dimLevel > 0 &&
        this.hasCapability('dim')
      ) {
        this.setCapabilityValue(
          'dim',
          dimLevel
        ).catch(
          () => this.error(
            'Dimmer update failed'
          )
        );
      }
    }

    const temperatureControls =
      controls.filter(
        (control) =>
          control.type === 'CCT' ||
          control.type === 'ColorTemperature'
      );

    if (temperatureControls.length === 1) {
      const control = temperatureControls[0];

      if (
        this.isFiniteNumber(control.min) &&
        this.isFiniteNumber(control.max) &&
        control.min > 0 &&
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
        this.isFiniteNumber(control.value)
      ) {
        const { min, max } =
          this.temperatureRange;

        const value = this.clamp(
          (max - control.value) / (max - min)
        );

        this.setCapabilityValue(
          'light_temperature',
          value
        ).catch(
          () => this.error(
            'Temperature update failed'
          )
        );
      }
    } else if (temperatureControls.length > 1) {
      this.temperatureRange = undefined;

      this.log(
        'Multiple Casambi temperature controls detected',
        {
          name: state.name,
          fixtureId: state.fixtureId,
          count: temperatureControls.length,
        }
      );
    }

    for (const control of controls) {
      const type = control.type.toLowerCase();
      if (type === 'vertical' && this.hasCapability('light_vertical') &&
          this.isFiniteNumber(control.value)) {
        this.setCapabilityValue('light_vertical', this.clamp(control.value))
          .catch(() => this.error('Vertical light update failed'));
      }
      if ((type === 'ambienttemperature' || (type === 'temperature' && control.name === 'ambienttemperature')) &&
          this.hasCapability('measure_temperature') && this.isFiniteNumber(control.value)) {
        this.setCapabilityValue('measure_temperature', control.value)
          .catch(() => this.error('Controller temperature update failed'));
      }
      const alarm = type === 'overheat' ? 'alarm_overheat' :
        type === 'ballastfailure' ? 'alarm_ballast_failure' : undefined;
      if (alarm && this.hasCapability(alarm) && typeof control.status === 'string') {
        const status = control.status.toLowerCase();
        if (status === 'ok' || status === 'error' || status === 'alarm' || status === 'fault') {
          this.setCapabilityValue(alarm, status !== 'ok')
            .catch(() => this.error('Controller alarm update failed'));
        } else {
          this.log('Unrecognized Casambi alarm status', { type, status });
        }
      }
      if (control.type === 'Slider') {
        this.log(
          'CASAMBI SLIDER DETECTED',
          {
            name: state.name,
            fixtureId: state.fixtureId,
            control,
          }
        );
      }
    }

    if (
      typeof state.status === 'string' &&
      state.status !== 'ok'
    ) {
      this.log(
        'CASAMBI DEVICE WARNING',
        {
          name: state.name,
          condition: state.condition,
          status: state.status,
        }
      );
    }
  }
}

module.exports = LuminaireDevice;
