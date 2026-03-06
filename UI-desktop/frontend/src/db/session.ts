/**
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import { createStore, del, entries, get, set } from 'idb-keyval';
import { v4 } from 'uuid';

import { Operator } from '@main/store/types';

export interface SessionMetaInfo {
  operator: Operator;
  [key: string]: any;
}

export interface SessionItem {
  id: string;
  name: string;
  meta: SessionMetaInfo;
  createdAt: number;
  updatedAt: number;
}

const sessionStore = createStore('magent_db', 'sessions');

export class SessionManager {
  async putSession(session: SessionItem): Promise<SessionItem> {
    await set(session.id, session, sessionStore);
    return session;
  }

  async createSession(
    name: string,
    meta: SessionMetaInfo = { operator: Operator.LocalComputer },
  ): Promise<SessionItem> {
    const now = Date.now();
    return await this.putSession({
      id: `session_${now}_${v4()}`,
      name,
      createdAt: now,
      updatedAt: now,
      meta,
    });
  }

  async getSession(id: string): Promise<SessionItem | null | undefined> {
    return await get(id, sessionStore);
  }

  async getAllSessions(): Promise<SessionItem[]> {
    const items = await entries(sessionStore);
    return items.map(([_, value]) => value as SessionItem);
  }

  async updateSession(
    id: string,
    updates: Partial<Pick<SessionItem, 'name' | 'meta'>>,
  ): Promise<SessionItem | null> {
    const session = await this.getSession(id);
    if (!session) return null;

    return await this.putSession({
      ...session,
      ...updates,
      updatedAt: Date.now(),
    });
  }

  async deleteSession(id: string): Promise<boolean> {
    const session = await this.getSession(id);
    if (!session) return false;

    await del(id, sessionStore);
    return true;
  }
}

export const sessionManager = new SessionManager();
