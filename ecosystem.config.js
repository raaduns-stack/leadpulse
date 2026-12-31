module.exports = {
  apps: [
    {
      name: 'web-dashboard',
      cwd: '/opt/leadpulse/current',
      script: 'node_modules/next/dist/bin/next',
      args: 'start -H 127.0.0.1 -p 3000',
      autorestart: true,
      max_memory_restart: '1G',
      env: {
        NODE_ENV: 'production',
      },
    },
    {
      name: 'sender-relay',
      cwd: '/opt/leadpulse/current',
      script: '/usr/bin/node',
      args: '--env-file=/opt/leadpulse/.env --experimental-strip-types src/campaign/relayServer.ts',
      autorestart: true,
      max_memory_restart: '512M',
      kill_timeout: 15000,
      env: { NODE_ENV: 'production', RELAY_HOST: '127.0.0.1', RELAY_PORT: '2525' },
    },
    {
      name: 'reply-poller',
      cwd: '/opt/leadpulse/current',
      script: '/usr/bin/node',
      args: '--env-file=/opt/leadpulse/.env --experimental-strip-types src/campaign/replyPoller.ts',
      autorestart: true,
      max_memory_restart: '512M',
      kill_timeout: 15000,
      env: { NODE_ENV: 'production' },
    },
    {
      name: 'enrich-worker',
      cwd: '/opt/leadpulse/current',
      script: '/usr/bin/node',
      args: '--env-file=/opt/leadpulse/.env --experimental-strip-types src/workers/enrichWorker.ts',
      autorestart: true,
      max_memory_restart: '512M',
      kill_timeout: 15000,
      env: {
        NODE_ENV: 'production',
      },
    },
  ],
};
