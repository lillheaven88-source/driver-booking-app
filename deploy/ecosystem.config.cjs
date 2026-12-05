// pm2 start deploy/ecosystem.config.cjs && pm2 save
module.exports = {
  apps: [
    {
      name: 'dilber-api',
      cwd: './apps/api',
      script: 'src/server.ts',
      interpreter: 'node',
      interpreter_args: '--env-file=.env',
      instances: 1, // matching timers are in-memory: run exactly one instance
      autorestart: true,
      max_memory_restart: '400M',
      kill_timeout: 5000,
    },
  ],
};
