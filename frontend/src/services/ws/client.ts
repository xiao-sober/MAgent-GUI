import { getEnv } from '@/config/env';

export type WsClient = {
  url: string;
  connect: () => WebSocket;
};

export function createWsClient(): WsClient {
  const { wsBaseUrl } = getEnv();
  return {
    url: wsBaseUrl,
    connect: () => new WebSocket(wsBaseUrl),
  };
}

