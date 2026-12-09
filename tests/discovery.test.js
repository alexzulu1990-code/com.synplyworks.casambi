
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

require('ts-node/register/transpile-only');

const networkId = 'test-network';

function unit(id, name, type = 'Luminaire') {
  return {
    id,
    name,
    type,
    address: `test-address-${id}`,
    fixtureId: 100,
    firmwareVersion: '50.0',
    groupId: 0,
    position: 0,
    online: true,
    dimLevel: 0.5,
  };
}

function indexUnits(units) {
  return Object.fromEntries(
    units.map(item => [String(item.id), item])
  );
}

async function discover({
  inventory = {},
  state = {},
  failInventory = false,
  failState = false,
} = {}) {
  const handlers = new Map();

  class MockDriver {
    constructor() {
      this.homey = {
        __: key => key,
      };
    }

    log() {}
    error() {}
  }

  class MockCasambiError extends Error {
    constructor(code, status) {
      super(code);
      this.code = code;
      this.status = status;
    }
  }

  class MockClient {
    async getNetworks() {
      return {
        [networkId]: {
          id: networkId,
          name: 'Test network',
        },
      };
    }

    async getNetworkUnits() {
      if (failInventory) {
        throw new MockCasambiError(
          'network_state_failed',
          503
        );
      }

      return inventory;
    }

    async getNetworkState() {
      if (failState) {
        throw new MockCasambiError(
          'network_state_failed',
          503
        );
      }

      return {
        id: networkId,
        units: state,
      };
    }

    async getFixtureInformation() {
      return {
        model: 'Test luminaire',
        controls: [],
      };
    }

    dispose() {}
  }

  const mockHomey = {
    Driver: MockDriver,
    env: {
      API_KEY: 'test-key-not-real',
    },
  };

  const driverPath = require.resolve(
    '../drivers/luminaires/driver.ts'
  );

  const originalLoad = Module._load;

  let Driver;

  delete require.cache[driverPath];

  try {
    Module._load = function (
      request,
      parent,
      isMain
    ) {
      if (request === 'homey') {
        return mockHomey;
      }

      if (request === 'homey/lib/PairSession') {
        return {};
      }

      if (request === '../../lib/client') {
        return {
          __esModule: true,
          default: MockClient,
          CasambiError: MockCasambiError,
        };
      }

      return originalLoad.call(
        this,
        request,
        parent,
        isMain
      );
    };

    Driver = require(driverPath).default;

  } finally {
    Module._load = originalLoad;
    delete require.cache[driverPath];
  }

  const driver = new Driver();

  await driver.onInit();

  await driver.onPair({
    setHandler(name, handler) {
      handlers.set(name, handler);
    },
  });

  await handlers.get('login')({
    username: 'test@example.invalid',
    password: 'test-password',
  });

  await handlers.get(
    'select_network_selection'
  )([
    { id: networkId },
  ]);

  return handlers.get('list_devices')();
}

test('Discover five Casambi luminaires', async () => {
  const inventory = indexUnits([
    unit(1, 'Luminaire 1'),
    unit(2, 'Luminaire 2'),
    unit(3, 'Mito volo'),
    unit(4, 'Mesa', 'Driver'),
    unit(5, 'Luminaire 5'),
  ]);

  const state = indexUnits([
    unit('1', 'Luminaire 1'),
    unit('2', 'Luminaire 2'),
  ]);

  const devices = await discover({
    inventory,
    state,
  });

  assert.equal(devices.length, 5);
});

test('Normalize string and numeric IDs', async () => {
  const devices = await discover({
    inventory: indexUnits([
      unit(8, 'Mito volo'),
    ]),
    state: indexUnits([
      unit('8', 'Mito volo'),
    ]),
  });

  assert.equal(devices.length, 1);
  assert.equal(devices[0].data.id, 8);
});

test('Exclude unsupported sensors', async () => {
  const devices = await discover({
    inventory: indexUnits([
      unit(1, 'Light'),
      unit(2, 'Motion sensor', 'Sensor'),
    ]),
  });

  assert.equal(devices.length, 1);
  assert.equal(devices[0].name, 'Light');
});

test('Discover units missing from inventory', async () => {
  const devices = await discover({
    inventory: indexUnits([
      unit(1, 'Light 1'),
    ]),
    state: indexUnits([
      unit('2', 'Light 2'),
    ]),
  });

  assert.equal(devices.length, 2);
});

test('Fallback when inventory fails', async () => {
  const devices = await discover({
    failInventory: true,
    state: indexUnits([
      unit('1', 'Light'),
    ]),
  });

  assert.equal(devices.length, 1);
});

test('Fallback when network state fails', async () => {
  const devices = await discover({
    failState: true,
    inventory: indexUnits([
      unit(1, 'Light'),
    ]),
  });

  assert.equal(devices.length, 1);
});

test('Report failure when both endpoints fail', async () => {
  await assert.rejects(
    discover({
      failInventory: true,
      failState: true,
    }),
    /network_state_failed/
  );
});

test('Reject invalid unit identifiers', async () => {
  const devices = await discover({
    inventory: indexUnits([
      unit(1, 'Valid light'),
      unit('invalid', 'Invalid light'),
      unit(-1, 'Invalid negative ID'),
    ]),
  });

  assert.equal(devices.length, 1);
  assert.equal(devices[0].data.id, 1);
});
