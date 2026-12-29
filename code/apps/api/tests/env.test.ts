import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getMosquittoConfig } from '../src/env';

describe('getMosquittoConfig', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    delete process.env.MQTT_URL;
    delete process.env.MOSQUITTO_DYNSEC_ADMIN_USER;
    delete process.env.MOSQUITTO_DYNSEC_PASSWORD;
    delete process.env.NODE_ENV;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('returns local development defaults when variables are unset', () => {
    expect(getMosquittoConfig()).toEqual({
      url: 'mqtt://localhost:1883',
      username: 'admin',
      password: 'iot-scada-local-dynsec-change-me',
    });
  });

  it('reads explicit overrides from environment variables', () => {
    process.env.MQTT_URL = 'mqtt://broker.internal:1884';
    process.env.MOSQUITTO_DYNSEC_ADMIN_USER = 'dynsec-admin';
    process.env.MOSQUITTO_DYNSEC_PASSWORD = 'custom-secret-value';

    expect(getMosquittoConfig()).toEqual({
      url: 'mqtt://broker.internal:1884',
      username: 'dynsec-admin',
      password: 'custom-secret-value',
    });
  });

  it('requires MOSQUITTO_DYNSEC_PASSWORD in production', () => {
    process.env.NODE_ENV = 'production';

    expect(() => getMosquittoConfig()).toThrow('MOSQUITTO_DYNSEC_PASSWORD');
  });
});
