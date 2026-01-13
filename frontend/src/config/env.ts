type AppEnv = {
  appName: string;
  apiBaseUrl: string;
  wsBaseUrl: string;
};

export function getEnv(): AppEnv {
  const env = import.meta.env;
  return {
    appName: env.VITE_APP_NAME ?? 'MAgent GUI',
    apiBaseUrl: env.VITE_API_BASE_URL ?? 'http://localhost:3000',
    wsBaseUrl: env.VITE_WS_BASE_URL ?? 'ws://localhost:3000',
  };
}

