
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

require('ts-node/register/transpile-only');

async function createDevice() {
  const values = new Map();
  const listeners = new Map();
  const commands = [];
  const warnings = [];

  let available = true;
  let disconnected = false;
  let multipleListener;

  class MockDevice {
    constructor() {
      this.homey = {
        __: key => key,
        app: {
          async connectDevice() {},
          disconnectDevice() {
            disconnected = true;
          },
          async updateDeviceState(device, state) {
            commands.push(state);
          },
        },
      };
    }

    log(...args) {
      warnings.push(args);
    }

    error() {}

    hasCapability(name) {
      return [
        'onoff',
        'dim',
        'light_temperature',
      ].includes(name);
    }

    async setCapabilityValue(name, value) {
      values.set(name, value);
    }

    async setAvailable() {
      available = true;
    }

    async setUnavailable() {
      available = false;
    }

    registerCapabilityListener(name, handler) {
      listeners.set(name, handler);
    }

    registerMultipleCapabilityListener(
      names,
      handler
    ) {
      multipleListener = handler;
    }
  }

  const devicePath = require.resolve(
    '../drivers/luminaires/device.ts'
  );

  const originalLoad = Module._load;

  let Device;

  delete require.cache[devicePath];

  try {
    Module._load = function (
      request,
      parent,
      isMain
    ) {
      if (request === 'homey') {
        return {
          Device: MockDevice,
        };
      }

      if (request === '../../app') {
        return {};
      }

      return originalLoad.call(
        this,
        request,
        parent,
        isMain
      );
    };

    const loaded = require(devicePath);

    Device = loaded.default || loaded;

  } finally {
    Module._load = originalLoad;
    delete require.cache[devicePath];
  }

  const device = new Device();

  await device.onInit();

  return {
    device,
    values,
    commands,
    warnings,
    listeners,
    changeLighting: value =>
      multipleListener(value),
    isAvailable: () => available,
    isDisconnected: () => disconnected,
  };
}

test('Update luminaire on/off and dim level', async () => {
  const { device, values } =
    await createDevice();

  device.updateState({
    online: true,
    dimLevel: 0.65,
  });

  assert.equal(values.get('onoff'), true);
  assert.equal(values.get('dim'), 0.65);
});

test('Switch luminaire off', async () => {
  const { device, values } =
    await createDevice();

  device.updateState({
    dimLevel: 0.7,
  });

  device.updateState({
    dimLevel: 0,
  });

  assert.equal(values.get('onoff'), false);
  assert.equal(values.get('dim'), 0.7);
});

test('Read nested dimmer controls', async () => {
  const { device, values } =
    await createDevice();

  device.updateState({
    controls: [
      [
        {
          type: 'Dimmer',
          value: 0.4,
        },
      ],
    ],
  });

  assert.equal(values.get('onoff'), true);
  assert.equal(values.get('dim'), 0.4);
});

test('Read nested color temperature', async () => {
  const { device, values } =
    await createDevice();

  device.updateState({
    controls: [
      [
        {
          type: 'CCT',
          min: 2700,
          max: 6000,
          value: 4350,
        },
      ],
    ],
  });

  assert.equal(
    values.get('light_temperature'),
    0.5
  );
});

test('Handle invalid and incomplete state', async () => {
  const { device, values } =
    await createDevice();

  assert.doesNotThrow(() => {
    device.updateState(null);
    device.updateState(undefined);
    device.updateState({});
    device.updateState({
      dimLevel: NaN,
      controls: [
        null,
        {},
        [
          null,
          {
            type: 'CCT',
            min: 6000,
            max: 2700,
            value: 4000,
          },
        ],
      ],
    });
  });

  assert.equal(values.size, 0);
});

test('Clamp dim level to valid range', async () => {
  const { device, values } =
    await createDevice();

  device.updateState({
    dimLevel: 1.5,
  });

  assert.equal(values.get('dim'), 1);

  device.updateState({
    dimLevel: -0.5,
  });

  assert.equal(values.get('onoff'), false);
});

test('Handle offline and online status', async () => {
  const { device, isAvailable } =
    await createDevice();

  device.updateState({
    online: false,
  });

  assert.equal(isAvailable(), false);

  device.updateState({
    online: true,
  });

  assert.equal(isAvailable(), true);
});

test('Send switch off command', async () => {
  const { changeLighting, commands } =
    await createDevice();

  await changeLighting({
    onoff: false,
  });

  assert.deepEqual(commands[0], {
    Dimmer: {
      value: 0,
    },
  });
});

test('Send switch on command', async () => {
  const { changeLighting, commands } =
    await createDevice();

  await changeLighting({
    onoff: true,
  });

  assert.deepEqual(commands[0], {
    Dimmer: {
      value: 1,
    },
  });
});

test('Send dimming command', async () => {
  const { changeLighting, commands } =
    await createDevice();

  await changeLighting({
    dim: 0.35,
  });

  assert.deepEqual(commands[0], {
    Dimmer: {
      value: 0.35,
    },
  });
});

test('Send color temperature command', async () => {
  const {
    device,
    listeners,
    commands,
  } = await createDevice();

  device.updateState({
    controls: [
      [
        {
          type: 'CCT',
          min: 2700,
          max: 6000,
          value: 4350,
        },
      ],
    ],
  });

  await listeners.get(
    'light_temperature'
  )(0.5);

  assert.deepEqual(commands[0], {
    ColorTemperature: {
      value: 4350,
    },
    Colorsource: {
      source: 'TW',
    },
  });
});

test('Reject temperature command without range', async () => {
  const { listeners, commands } =
    await createDevice();

  await assert.rejects(
    listeners.get('light_temperature')(0.5),
    /temperature_unavailable/
  );

  assert.equal(commands.length, 0);
});

test('Avoid ambiguous temperature channels', async () => {
  const {
    device,
    listeners,
    commands,
  } = await createDevice();

  device.updateState({
    controls: [
      [
        {
          type: 'CCT',
          min: 2700,
          max: 6000,
          value: 4000,
        },
      ],
      [
        {
          type: 'CCT',
          min: 2200,
          max: 5000,
          value: 3500,
        },
      ],
    ],
  });

  await assert.rejects(
    listeners.get('light_temperature')(0.5),
    /temperature_unavailable/
  );

  assert.equal(commands.length, 0);
});

test('Detect advanced slider controls', async () => {
  const { device, warnings } =
    await createDevice();

  device.updateState({
    name: 'Mito volo',
    fixtureId: 23799,
    controls: [
      [
        {
          type: 'Slider',
          value: 0.5,
        },
      ],
    ],
  });

  assert.ok(
    warnings.some(
      entry =>
        entry[0] === 'CASAMBI SLIDER DETECTED'
    )
  );
});

test('Release resources when device is deleted', async () => {
  const {
    device,
    values,
    isDisconnected,
  } = await createDevice();

  await device.onDeleted();

  assert.equal(isDisconnected(), true);

  device.updateState({
    dimLevel: 0.8,
  });

  assert.equal(values.size, 0);
});
