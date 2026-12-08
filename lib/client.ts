      const message = JSON.stringify({
        method: 'open',
        id: network.id,
        session: network.sessionId,
        ref: 'REFERENCE-ID',
        wire: this.wire,
        type: 1,
      });

      socket.send(message, (error) => {
        if (error) {
          reconnect();
        }
      });
    });

    socket.onmessage = (event: WebSocket.MessageEvent) => {
      try {
        const data = JSON.parse(event.data.toString());

        if (data.method === 'unitChanged') {
          const callbacks =
            this.unitChangedNetworkCallbacks[sessionKey] || [];

          callbacks.forEach(
            ({ deviceId, unitChangedCallback }) => {
              if (String(deviceId) === String(data.id)) {
                try {
                  unitChangedCallback(data);
                } catch {
                  console.log(
                    'Casambi device state update failed'
                  );
                }
              }
            }
          );
        } else if (data.method === 'networkUpdated') {
          console.log('Casambi network updated');
        } else if (data.method === 'peerChanged') {
          console.log('Casambi peer state changed');
        }
      } catch {
        console.log('Invalid Casambi WebSocket message');
      }
    };

    socket.on('error', () => {
      console.log('Casambi WebSocket error');
      reconnect();
    });

    socket.on('close', () => {
      console.log('Casambi WebSocket closed');
      reconnect();
    });

    return socket;
  }

  protected isAuthenticated = (): boolean => {
    return !!this.networks;
  };

  protected async login(): Promise<NetworkList> {
    if (this.loginPromise) {
      return this.loginPromise;
    }

    this.loginPromise = this.performLogin();

    try {
      return await this.loginPromise;
    } finally {
      this.loginPromise = undefined;
    }
  }

  private async performLogin(): Promise<NetworkList> {
    delete this.headers['X-Casambi-Session'];

    const response = await this.request(
      `${BASE_URL}/networks/session`,
      {
        method: 'POST',
        body: JSON.stringify({
          email: this.username,
          password: this.password,
        }),
        headers: this.headers as HeaderInit,
      }
    );

    if (!response.ok) {
      throw new CasambiError(
        'authentication_failed',
        response.status
      );
    }

    const networks = (await response.json()) as NetworkList;
    if (this.disposed) {
      throw new CasambiError('connection_failed');
    }
    this.networks = networks;

    console.log('Casambi authentication succeeded');

    return this.networks;
  }
}
