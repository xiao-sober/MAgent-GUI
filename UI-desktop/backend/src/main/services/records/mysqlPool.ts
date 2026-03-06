/**
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import mysql, { type Pool, type PoolOptions } from 'mysql2/promise';

import * as env from '@main/env';
import { logger } from '@main/logger';

export type RecordsMysqlConfig = Required<
  Pick<PoolOptions, 'host' | 'port' | 'user' | 'database'>
> &
  Pick<PoolOptions, 'password' | 'connectionLimit'>;

export function getRecordsMysqlConfig(): RecordsMysqlConfig | null {
  if (!env.mysqlHost || !env.mysqlUser || !env.mysqlDatabase) {
    return null;
  }

  if (!Number.isFinite(env.mysqlPort) || env.mysqlPort <= 0) {
    throw new Error(
      `Invalid MAGENT_MYSQL_PORT: ${process.env.MAGENT_MYSQL_PORT}`,
    );
  }

  if (
    !Number.isFinite(env.mysqlConnectionLimit) ||
    env.mysqlConnectionLimit <= 0
  ) {
    throw new Error(
      `Invalid MAGENT_MYSQL_CONNECTION_LIMIT: ${process.env.MAGENT_MYSQL_CONNECTION_LIMIT}`,
    );
  }

  return {
    host: env.mysqlHost,
    port: env.mysqlPort,
    user: env.mysqlUser,
    password: env.mysqlPassword,
    database: env.mysqlDatabase,
    connectionLimit: env.mysqlConnectionLimit,
  };
}

let pool: Pool | null = null;

async function ensureDatabaseExists(config: RecordsMysqlConfig) {
  const dbName = config.database.replace(/`/g, '``');
  const adminPool = mysql.createPool({
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    connectionLimit: 1,
    charset: 'utf8mb4',
    enableKeepAlive: true,
    multipleStatements: false,
  });

  try {
    const connection = await adminPool.getConnection();
    try {
      await connection.query(
        `CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
      );
    } finally {
      connection.release();
    }
  } finally {
    await adminPool.end().catch(() => {});
  }
}

export async function getRecordsPool(): Promise<Pool | null> {
  if (pool) return pool;

  const config = getRecordsMysqlConfig();
  if (!config) {
    logger.info(
      '[records][mysql] disabled (missing MAGENT_MYSQL_HOST/USER/DATABASE)',
    );
    return null;
  }

  pool = mysql.createPool({
    ...config,
    charset: 'utf8mb4',
    enableKeepAlive: true,
    multipleStatements: false,
  });

  // Verify connectivity early (fail fast, but do not crash the app).
  try {
    const connection = await pool.getConnection();
    try {
      await connection.ping();
    } finally {
      connection.release();
    }
    logger.info('[records][mysql] connected');
  } catch (error) {
    // Best-effort: create database if missing, then retry once.
    const err = error as any;
    if (err?.code === 'ER_BAD_DB_ERROR') {
      logger.warn(
        `[records][mysql] database "${config.database}" not found, attempting to create...`,
      );
      try {
        await ensureDatabaseExists(config);
        await pool.end().catch(() => {});
        pool = mysql.createPool({
          ...config,
          charset: 'utf8mb4',
          enableKeepAlive: true,
          multipleStatements: false,
        });

        const connection = await pool.getConnection();
        try {
          await connection.ping();
        } finally {
          connection.release();
        }
        logger.info('[records][mysql] connected (after creating database)');
        return pool;
      } catch (createDbError) {
        logger.error('[records][mysql] create database failed:', createDbError);
      }
    }

    logger.error('[records][mysql] connection failed:', error);
    await pool.end().catch(() => {});
    pool = null;
    return null;
  }

  return pool;
}

export async function closeRecordsPool() {
  if (!pool) return;
  const p = pool;
  pool = null;
  await p.end();
}
