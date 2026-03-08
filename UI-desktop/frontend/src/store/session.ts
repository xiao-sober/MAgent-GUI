/**
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import { create } from 'zustand';
import { type SessionItem, type SessionMetaInfo } from '@renderer/db/session';
import { api } from '@renderer/api';
import { getState as getMainState } from '@renderer/hooks/useStore';
import type { ConversationWithSoM } from '@main/shared/types';
import { Operator } from '@main/store/types';
import {
  cacheSessionMessages,
  clearPersistedSessionMessages,
  createPersistedSession,
  createSessionMessagesCache,
  deletePersistedSession,
  loadPersistedSession,
  loadPersistedSessionMessages,
  loadPersistedSessions,
  updatePersistedSession,
} from '@renderer/utils/sessionPersistence';

interface SessionState {
  loading: boolean;
  error: Error | null;
  currentSessionId: string;
  sessions: SessionItem[];
  chatMessages: ConversationWithSoM[];

  setCurrentSessionId: (id: string) => void;
  setSessions: (sessions: SessionItem[]) => void;
  setChatMessages: (messages: ConversationWithSoM[]) => void;
  setError: (error: Error | null) => void;
  setLoading: (loading: boolean) => void;

  // messages
  createMessage: (
    sessionId: string,
    messages: ConversationWithSoM[],
  ) => Promise<ConversationWithSoM[] | null>;
  getMessages: (sessionId: string) => Promise<ConversationWithSoM[]>;
  updateMessages: (
    sessionId: string,
    messages: ConversationWithSoM[],
  ) => Promise<ConversationWithSoM[] | null>;
  deleteMessages: (sessionId: string) => Promise<boolean>;

  // Sessions
  fetchSessions: () => Promise<void>;
  createSession: (
    name: string,
    meta?: SessionMetaInfo,
  ) => Promise<SessionItem | null>;
  getSession: (id: string) => Promise<SessionItem | null>;
  updateSession: (
    id: string,
    updates: Partial<Pick<SessionItem, 'name' | 'meta'>>,
  ) => Promise<SessionItem | null>;
  deleteSession: (id: string) => Promise<boolean>;
  setActiveSession: (sessionId: string) => Promise<void>;
}

export const useSessionStore = create<SessionState>((set, get) => ({
  sessions: [],
  loading: true,
  error: null,
  currentSessionId: '',
  chatMessages: [],

  setCurrentSessionId: (id) => set({ currentSessionId: id }),
  setSessions: (sessions) => set({ sessions }),
  setChatMessages: (messages) => set({ chatMessages: messages }),
  setError: (error) => set({ error }),
  setLoading: (loading) => set({ loading }),

  fetchSessions: async () => {
    try {
      set({ loading: true });
      const allSessions = await loadPersistedSessions();
      set({ sessions: allSessions });
    } catch (err) {
      console.error('fetchSessions', err);

      set({
        error:
          err instanceof Error ? err : new Error('Failed to fetch sessions'),
      });
    } finally {
      set({ loading: false });
    }
  },

  createSession: async (name, meta = { operator: Operator.LocalComputer }) => {
    try {
      if (!getMainState().thinking) {
        await api.clearHistory();
      }

      const newSession = await createPersistedSession(name, meta);

      set((state) => ({
        sessions: [
          newSession,
          ...state.sessions.filter((s) => s.id !== newSession.id),
        ],
        currentSessionId: newSession.id,
      }));

      await get().createMessage(newSession.id, []);
      return newSession;
    } catch (err) {
      console.error('createSession', err);

      set({
        error:
          err instanceof Error ? err : new Error('Failed to create session'),
      });
      return null;
    }
  },

  getSession: async (id) => {
    const session = await loadPersistedSession(id);

    if (session) {
      return session;
    }

    return null;
  },

  updateSession: async (id, updates) => {
    try {
      const updatedSession = await updatePersistedSession(id, updates);
      if (!updatedSession) {
        return null;
      }
      set((state) => ({
        sessions: state.sessions.map((session) =>
          session.id === id ? updatedSession : session,
        ),
      }));
      return updatedSession;
    } catch (err) {
      console.error('updateSession', err);

      set({
        error:
          err instanceof Error ? err : new Error('Failed to update session'),
      });
      return null;
    }
  },

  deleteSession: async (id) => {
    try {
      const deleted = await deletePersistedSession(id);

      if (deleted) {
        set((state) => ({
          sessions: state.sessions.filter((session) => session.id !== id),
          currentSessionId:
            state.currentSessionId === id ? '' : state.currentSessionId,
          chatMessages: state.currentSessionId === id ? [] : state.chatMessages,
        }));
      }
      return deleted;
    } catch (err) {
      console.error('deleteSession', err);

      set({
        error:
          err instanceof Error ? err : new Error('Failed to delete session'),
      });
      return false;
    }
  },

  createMessage: async (sessionId, messages) => {
    try {
      const updatedMessages = await createSessionMessagesCache(
        sessionId,
        messages,
      );
      set(() => ({
        chatMessages: updatedMessages,
      }));
      return updatedMessages;
    } catch (err) {
      console.error('createMessage', err);

      set({
        error: err instanceof Error ? err : new Error('Failed to add messages'),
      });
      return null;
    }
  },

  getMessages: async (sessionId) => {
    try {
      if (!sessionId) {
        set(() => ({ chatMessages: [] }));
        return [];
      }

      const messages = await loadPersistedSessionMessages(sessionId);
      set(() => ({
        chatMessages: messages,
      }));
      return messages;
    } catch (err) {
      console.error('getMessages', err);

      set({
        error: err instanceof Error ? err : new Error('Failed to get messages'),
      });
      return [];
    }
  },

  updateMessages: async (sessionId, messages) => {
    try {
      const updatedMessages = await cacheSessionMessages(sessionId, messages);
      set(() => ({
        chatMessages: updatedMessages,
      }));
      return updatedMessages;
    } catch (err) {
      console.error('updateMessages', err);

      set({
        error:
          err instanceof Error ? err : new Error('Failed to update messages'),
      });
      return null;
    }
  },

  deleteMessages: async (sessionId) => {
    try {
      if (!getMainState().thinking) {
        await api.clearHistory();
      }

      const deleted = await clearPersistedSessionMessages(sessionId);
      if (deleted && sessionId === get().currentSessionId) {
        set(() => ({
          chatMessages: [],
        }));
      }
      return deleted;
    } catch (err) {
      console.error('deleteMessages', err);

      set({
        error:
          err instanceof Error ? err : new Error('Failed to delete messages'),
      });
      return false;
    }
  },

  setActiveSession: async (sessionId) => {
    try {
      if (!getMainState().thinking) {
        await api.clearHistory();
      }

      set({ currentSessionId: sessionId });
      await get().getMessages(sessionId);
    } catch (err) {
      console.error('setActiveSession', err);

      set({
        error:
          err instanceof Error ? err : new Error('Failed to set ActiveSession'),
      });
    }
  },
}));
