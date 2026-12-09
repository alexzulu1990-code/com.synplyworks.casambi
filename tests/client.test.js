
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { EventEmitter } = require('node:events');

require('ts-node/register/transpile-only');

const networkId = 'test-network';
const sessionId = 'test-session';
const apiKey = 'test-api-key';

function response(status, data) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return data;
    },
  };
}

function createClient(t) {
  const requests = [];
  const sockets = [];
  const responses = [];

  const networks = {
    [networkId]: {
      id: networkId,
      name: 'Test network',
      sessionId,
    },
  };

  async function mockFetch(url, options) {
    requests.push({
      url,
      ...options,
      headers: { ...options.headers },
    });

    if (responses.length > 0) {
      const next = responses.shift();

      if (next instanceof Error) {
        throw next;
      }

      return next;
    }

    if (url.endsWith('/networks/session')) {
      return response(200, networks);
    }

    if (url.endsWith('/units')) {
      return response(200, {
        8: {
          id: 8,
          name: 'Test luminaire',
          type: 'Luminaire',
          fixtureId: 23799,
        },
      });
    }

    if (url.endsWith('/state')) {
      return response(200, {
        id: networkId,
        units: {},
      });
    }

    if (url.includes('/fixtures/')) {
      return response(200, {
        model: 'Test fixture',
        controls: [],
      });
    }

    return response(404, {});
  }

  class MockWebSocket extends EventEmitter {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;

    constructor(url, protocol) {
      super();

      this.url = url;
      this.protocol = protocol;
      this.readyState = MockWebSocket.CONNECTING;
      this.messages = [];
      this.failSend = false;

      sockets.push(this);
    }

    send(data, callback) {
      if (this.failSend) {
        if (callback) {
          callback(new Error('Simulated send error'));
        }

        return;
      }

      this.messages.push(JSON.parse(data));

      if (callback) {
        callback();
      }
    }

    open() {
      this.readyState = MockWebSocket.OPEN;
      this.emit('open');
    }

    receive(data) {
      if (this.onmessage) {
        this.onmessage({
          data: JSON.stringify(data),
        });
      }
    }

    terminate() {
      if (this.readyState === MockWebSocket.CLOSED) {
        return;
      }

      this.readyState = MockWebSocket.CLOSED;
      this.emit('close');
    }
  }

  const clientPath = require.resolve(
    '../lib/client.ts'
  );

  const originalLoad = Module._load;

  let Client;
  let CasambiError;

  delete require.cache[clientPath];

  try {
    Module._load = function (
      request,
      parent,
      isMain
    ) {
      if (request === 'node-fetch') {
        return mockFetch;
      }

      if (request === 'ws') {
        return MockWebSocket;
      }

      return originalLoad.call(
        this,
        request,
        parent,
        isMain
      );
    };

    const loaded = require(clientPath);

    Client = loaded.default;
    CasambiError = loaded.CasambiError;

  } finally {
    Module._load = originalLoad;
    delete require.cache[clientPath];
  }

  const client = new Client(
    apiKey,
    'test@example.invalid',
    'test-password'
  );

  t.after(() => {
    client.dispose();
  });

  return {
    client,
    Client,
    CasambiError,
    requests,
    responses,
    sockets,
    MockWebSocket,
  };
}

test('Reject missing API key', t => {
  const { Client } = createClient(t);

  assert.throws(
    () => new Client('', 'user', 'password'),
    /api_key_missing/
  );
});

test('Authenticate using correct HTTP headers', async t => {
  const { client, requests } = createClient(t);

  await client.getNetworks();

  assert.equal(requests.length, 1);
  assert.equal(requests[0].method, 'POST');

  assert.equal(
    requests[0].headers['X-Casambi-Key'],
    apiKey
  );

  assert.deepEqual(
    JSON.parse(requests[0].body),
    {
      email: 'test@example.invalid',
      password: 'test-password',
    }
  );

  assert.equal(
    requests[0].headers['X-Casambi-Session'],
    undefined
  );
});

test('Reuse authenticated session', async t => {
  const { client, requests } = createClient(t);

  await client.getNetworks();
  await client.getNetworks();
  await client.getNetworks();

  assert.equal(requests.length, 1);
});

test('Prevent simultaneous duplicate logins', async t => {
  const { client, requests } = createClient(t);

  await Promise.all([
    client.getNetworks(),
    client.getNetworks(),
    client.getNetworks(),
  ]);

  assert.equal(requests.length, 1);
});

test('Reject unknown network', async t => {
  const { client } = createClient(t);

  await assert.rejects(
    client.getNetwork('unknown-network'),
    /network_not_found/
  );
});

test('Request network inventory with session', async t => {
  const { client, requests } = createClient(t);

  const units =
    await client.getNetworkUnits(networkId);

  assert.equal(units[8].id, 8);

  const request = requests[1];

  assert.ok(request.url.endsWith('/units'));
  assert.equal(request.method, 'GET');

  assert.equal(
    request.headers['X-Casambi-Session'],
    sessionId
  );
});

test('Reject malformed network inventory', async t => {
  const { client, responses } = createClient(t);

  await client.getNetworks();

  responses.push(response(200, []));

  await assert.rejects(
    client.getNetworkUnits(networkId),
    /network_state_failed/
  );
});

for (const status of [401, 403, 429, 503]) {
  test(`Preserve HTTP error ${status}`, async t => {
    const { client, responses } = createClient(t);

    await client.getNetworks();

    responses.push(response(status, {}));

    await assert.rejects(
      client.getNetworkState(networkId),
      error => {
        assert.equal(
          error.code,
          'network_state_failed'
        );

        assert.equal(error.status, status);

        return true;
      }
    );
  });
}

test('Handle HTTP connection failure', async t => {
  const { client, responses } = createClient(t);

  responses.push(
    new Error('Simulated network failure')
  );

  await assert.rejects(
    client.getNetworks(),
    /connection_failed/
  );
});

test('Request fixture information', async t => {
  const { client, requests } = createClient(t);

  const fixture =
    await client.getFixtureInformation(
      networkId,
      23799
    );

  assert.equal(fixture.model, 'Test fixture');

  assert.ok(
    requests[1].url.endsWith('/fixtures/23799')
  );

  assert.equal(
    requests[1].headers['X-Casambi-Session'],
    sessionId
  );
});

test('Reuse WebSocket for multiple devices', async t => {
  const { client, sockets } = createClient(t);

  await client.addUnitChangedHandler(
    networkId,
    8,
    () => {}
  );

  await client.addUnitChangedHandler(
    networkId,
    10,
    () => {}
  );

  assert.equal(sockets.length, 1);
});

test('Open WebSocket using network session', async t => {
  const { client, sockets } = createClient(t);

  await client.addUnitChangedHandler(
    networkId,
    8,
    () => {}
  );

  sockets[0].open();

  const message = sockets[0].messages[0];

  assert.equal(message.method, 'open');
  assert.equal(message.id, networkId);
  assert.equal(message.session, sessionId);
  assert.equal(sockets[0].protocol, apiKey);
});

test('Dispatch events to correct luminaire', async t => {
  const { client, sockets } = createClient(t);

  const first = [];
  const second = [];

  await client.addUnitChangedHandler(
    networkId,
    8,
    state => first.push(state)
  );

  await client.addUnitChangedHandler(
    networkId,
    10,
    state => second.push(state)
  );

  sockets[0].open();

  sockets[0].receive({
    method: 'unitChanged',
    id: '8',
    dimLevel: 0.6,
  });

  assert.equal(first.length, 1);
  assert.equal(first[0].dimLevel, 0.6);
  assert.equal(second.length, 0);
});

test('Send lighting command through WebSocket', async t => {
  const { client, sockets } = createClient(t);

  await client.addUnitChangedHandler(
    networkId,
    8,
    () => {}
  );

  sockets[0].open();

  await client.updateDeviceState(
    networkId,
    8,
    {
      Dimmer: { value: 0.5 },
    }
  );

  const message = sockets[0].messages[1];

  assert.equal(message.method, 'controlUnit');
  assert.equal(message.id, 8);

  assert.deepEqual(
    message.targetControls,
    {
      Dimmer: { value: 0.5 },
    }
  );
});

test('Reject command when WebSocket is disconnected', async t => {
  const { client } = createClient(t);

  await assert.rejects(
    client.updateDeviceState(
      networkId,
      8,
      { Dimmer: { value: 1 } }
    ),
    /websocket_disconnected/
  );
});

test('Release socket after last device is removed', async t => {
  const {
    client,
    sockets,
    MockWebSocket,
  } = createClient(t);

  await client.addUnitChangedHandler(
    networkId,
    8,
    () => {}
  );

  await client.addUnitChangedHandler(
    networkId,
    10,
    () => {}
  );

  sockets[0].open();

  client.removeUnitChangedHandler(networkId, 8);

  assert.equal(
    sockets[0].readyState,
    MockWebSocket.OPEN
  );

  client.removeUnitChangedHandler(networkId, 10);

  assert.equal(
    sockets[0].readyState,
    MockWebSocket.CLOSED
  );

  assert.equal(
    Object.keys(client.pingTimers).length,
    0
  );

  assert.equal(
    Object.keys(client.reconnectTimers).length,
    0
  );
});

test('Schedule reconnection and cancel on disposal', async t => {
  const {
    client,
    sockets,
  } = createClient(t);

  await client.addUnitChangedHandler(
    networkId,
    8,
    () => {}
  );

  sockets[0].open();
  sockets[0].terminate();

  assert.equal(
    Object.keys(client.reconnectTimers).length,
    1
  );

  client.dispose();

  assert.equal(
    Object.keys(client.reconnectTimers).length,
    0
  );

  assert.equal(
    Object.keys(client.pingTimers).length,
    0
  );

  await assert.rejects(
    client.getNetworks(),
    /connection_failed/
  );
});
