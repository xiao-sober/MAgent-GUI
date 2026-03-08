import type { ConversationWithSoM } from '@main/shared/types';
import { Operator } from '@main/store/types';
import { api } from '@renderer/api';
import { chatManager } from '@renderer/db/chat';
import {
  sessionManager,
  type SessionItem,
  type SessionMetaInfo,
} from '@renderer/db/session';
import { mergeScheduledTaskMessages } from '@renderer/utils/scheduledTaskMessages';

type RemoteSessionLike =
  | NonNullable<Awaited<ReturnType<typeof api.recordsGetSession>>>
  | Awaited<ReturnType<typeof api.recordsListSessions>>[number];

function normalizeSessionItem(session: RemoteSessionLike | SessionItem): SessionItem {
  const meta = (session?.meta || {}) as Record<string, unknown>;
  const operator =
    meta.operator === Operator.LocalBrowser
      ? Operator.LocalBrowser
      : Operator.LocalComputer;

  return {
    id: String(session.id),
    name: String(session.name || ''),
    meta: {
      ...meta,
      operator,
    } as SessionMetaInfo,
    createdAt: Number(session.createdAt || Date.now()),
    updatedAt: Number(session.updatedAt || Date.now()),
  };
}

function sortSessions(sessions: SessionItem[]) {
  return [...sessions].sort((a, b) => {
    const updatedDiff = (b.updatedAt || 0) - (a.updatedAt || 0);
    if (updatedDiff !== 0) return updatedDiff;
    return (b.createdAt || 0) - (a.createdAt || 0);
  });
}

function mergeSessionItems(
  primary: RemoteSessionLike | SessionItem,
  secondary?: SessionItem | null,
): SessionItem {
  const normalizedPrimary = normalizeSessionItem(primary);
  if (!secondary) return normalizedPrimary;

  const primaryIsNewer =
    (normalizedPrimary.updatedAt || 0) >= (secondary.updatedAt || 0);
  const newer = primaryIsNewer ? normalizedPrimary : secondary;
  const older = primaryIsNewer ? secondary : normalizedPrimary;

  return {
    ...older,
    ...newer,
    meta: {
      ...(older.meta || {}),
      ...(newer.meta || {}),
    },
  };
}

async function tryListRemoteSessions() {
  try {
    return await api.recordsListSessions();
  } catch (error) {
    console.error('recordsListSessions failed', error);
    return null;
  }
}

async function tryGetRemoteSession(sessionId: string) {
  try {
    return await api.recordsGetSession({ sessionId });
  } catch (error) {
    console.error('recordsGetSession failed', error);
    return null;
  }
}

async function tryGetRemoteSessionMessages(sessionId: string) {
  try {
    return await api.recordsGetSessionMessages({ sessionId });
  } catch (error) {
    console.error('recordsGetSessionMessages failed', error);
    return null;
  }
}

async function tryListScheduledTasks(sessionId: string) {
  try {
    return await api.listScheduledAgentRuns({ sessionId });
  } catch (error) {
    console.error('listScheduledAgentRuns failed', error);
    return [];
  }
}

export async function loadPersistedSessions(): Promise<SessionItem[]> {
  const [localSessions, remoteSessions] = await Promise.all([
    sessionManager.getAllSessions().catch((error) => {
      console.error('getAllSessions failed', error);
      return [] as SessionItem[];
    }),
    tryListRemoteSessions(),
  ]);

  if (!remoteSessions) {
    return sortSessions(localSessions);
  }

  const merged = new Map<string, SessionItem>();

  for (const item of localSessions) {
    merged.set(item.id, normalizeSessionItem(item));
  }

  for (const item of remoteSessions) {
    const mergedItem = mergeSessionItems(item, merged.get(item.id));
    merged.set(item.id, mergedItem);
    void sessionManager.putSession(mergedItem).catch((error) => {
      console.error('cache remote session failed', error);
    });
  }

  return sortSessions([...merged.values()]);
}

export async function loadPersistedSession(
  sessionId: string,
): Promise<SessionItem | null> {
  const [localSession, remoteSession] = await Promise.all([
    sessionManager.getSession(sessionId).catch((error) => {
      console.error('getSession failed', error);
      return null;
    }),
    tryGetRemoteSession(sessionId),
  ]);

  if (remoteSession) {
    const merged = mergeSessionItems(remoteSession, localSession || undefined);
    await sessionManager.putSession(merged).catch((error) => {
      console.error('cache remote session failed', error);
    });
    return merged;
  }

  return localSession || null;
}

export async function createPersistedSession(
  name: string,
  meta: SessionMetaInfo,
): Promise<SessionItem> {
  const session = await sessionManager.createSession(name, meta);

  try {
    const remote = await api.recordsUpsertSession({
      sessionId: session.id,
      name: session.name,
      operator: String(session.meta?.operator || ''),
      metaJson: session.meta,
      createdAtMs: session.createdAt,
      updatedAtMs: session.updatedAt,
    });

    if (!remote) return session;

    const merged = mergeSessionItems(remote, session);
    await sessionManager.putSession(merged).catch((error) => {
      console.error('cache remote session failed', error);
    });
    return merged;
  } catch (error) {
    console.error('recordsUpsertSession failed', error);
    return session;
  }
}

export async function updatePersistedSession(
  id: string,
  updates: Partial<Pick<SessionItem, 'name' | 'meta'>>,
): Promise<SessionItem | null> {
  const existingSession = await loadPersistedSession(id);
  if (!existingSession) return null;

  const localSession = await sessionManager.putSession({
    ...existingSession,
    ...updates,
    updatedAt: Date.now(),
  });

  try {
    const remote = await api.recordsUpsertSession({
      sessionId: localSession.id,
      name: localSession.name,
      operator: String(localSession.meta?.operator || ''),
      metaJson: localSession.meta,
      createdAtMs: localSession.createdAt,
      updatedAtMs: localSession.updatedAt,
    });

    if (!remote) return localSession;

    const merged = mergeSessionItems(remote, localSession);
    await sessionManager.putSession(merged).catch((error) => {
      console.error('cache remote session failed', error);
    });
    return merged;
  } catch (error) {
    console.error('recordsUpsertSession failed', error);
    return localSession;
  }
}

export async function loadPersistedSessionMessages(
  sessionId: string,
): Promise<ConversationWithSoM[]> {
  const [remoteMessages, localMessages, scheduledTasks] = await Promise.all([
    tryGetRemoteSessionMessages(sessionId),
    chatManager.getSessionMessages(sessionId).catch((error) => {
      console.error('getSessionMessages failed', error);
      return null;
    }),
    tryListScheduledTasks(sessionId),
  ]);

  const baseMessages = remoteMessages ?? localMessages ?? [];
  const mergedMessages = mergeScheduledTaskMessages(baseMessages, scheduledTasks);

  await chatManager.updateSessionMessages(sessionId, mergedMessages).catch((error) => {
    console.error('cache merged session messages failed', error);
  });

  return mergedMessages;
}

export async function cacheSessionMessages(
  sessionId: string,
  messages: ConversationWithSoM[],
) {
  return await chatManager.updateSessionMessages(sessionId, messages);
}

export async function createSessionMessagesCache(
  sessionId: string,
  messages: ConversationWithSoM[],
) {
  return await chatManager.createSessionMessages(sessionId, messages);
}

export async function clearPersistedSessionMessages(sessionId: string) {
  let remoteCleared: boolean | null = null;
  try {
    remoteCleared = await api.recordsClearSessionMessages({ sessionId });
  } catch (error) {
    console.error('recordsClearSessionMessages failed', error);
  }

  const localCleared = await chatManager
    .deleteSessionMessages(sessionId)
    .catch((error) => {
      console.error('deleteSessionMessages failed', error);
      return false;
    });

  return remoteCleared === null ? localCleared : remoteCleared || localCleared;
}

export async function deletePersistedSession(sessionId: string) {
  let remoteDeleted: boolean | null = null;
  try {
    remoteDeleted = await api.recordsDeleteSession({ sessionId });
  } catch (error) {
    console.error('recordsDeleteSession failed', error);
  }

  const [localDeleted, localMessagesDeleted] = await Promise.all([
    sessionManager.deleteSession(sessionId).catch((error) => {
      console.error('deleteSession failed', error);
      return false;
    }),
    chatManager.deleteSessionMessages(sessionId).catch((error) => {
      console.error('deleteSessionMessages failed', error);
      return false;
    }),
  ]);

  const localResult = localDeleted || localMessagesDeleted;
  return remoteDeleted === null ? localResult : remoteDeleted || localResult;
}
