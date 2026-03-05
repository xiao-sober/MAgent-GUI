/**
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import type { RowDataPacket } from 'mysql2';
import type { Pool } from 'mysql2/promise';

import { logger } from '@main/logger';

type Migration = {
  version: number;
  name: string;
  statements: string[];
};

const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'init_records_schema',
    statements: [
      `
      CREATE TABLE IF NOT EXISTS magent_session (
        session_id     VARCHAR(128) PRIMARY KEY,
        name           VARCHAR(255) NOT NULL,
        operator       VARCHAR(64)  NOT NULL,
        meta_json      JSON NULL,
        created_at_ms  BIGINT NOT NULL,
        updated_at_ms  BIGINT NOT NULL,
        KEY idx_session_updated (updated_at_ms),
        KEY idx_session_operator (operator)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
      `,
      `
      CREATE TABLE IF NOT EXISTS magent_run (
        run_id                 CHAR(36) PRIMARY KEY,
        session_id             VARCHAR(128) NOT NULL,
        run_seq                INT UNSIGNED NOT NULL,
        source                 VARCHAR(16) NOT NULL,
        source_key             VARCHAR(191) NOT NULL,
        instruction_text       MEDIUMTEXT NOT NULL,
        operator               VARCHAR(64) NOT NULL,
        rest_user_data_json    JSON NULL,
        settings_snapshot_json JSON NULL,
        status                 VARCHAR(32) NOT NULL,
        error_json             JSON NULL,
        started_at_ms          BIGINT NOT NULL,
        ended_at_ms            BIGINT NULL,
        UNIQUE KEY uq_run_session_seq (session_id, run_seq),
        UNIQUE KEY uq_run_source_key (session_id, source, source_key),
        KEY idx_run_session_time (session_id, started_at_ms),
        CONSTRAINT fk_run_session
          FOREIGN KEY (session_id) REFERENCES magent_session(session_id)
          ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
      `,
      `
      CREATE TABLE IF NOT EXISTS magent_artifact (
        artifact_id    CHAR(36) PRIMARY KEY,
        run_id         CHAR(36) NOT NULL,
        seq_in_run     INT UNSIGNED NOT NULL,
        kind           VARCHAR(32) NOT NULL,
        mime           VARCHAR(64) NOT NULL,
        rel_path       VARCHAR(1024) NOT NULL,
        size_bytes     INT UNSIGNED NOT NULL,
        sha256         BINARY(32) NULL,
        width          INT UNSIGNED NULL,
        height         INT UNSIGNED NULL,
        scale_factor   DOUBLE NULL,
        created_at_ms  BIGINT NOT NULL,
        UNIQUE KEY uq_artifact_run_kind_seq (run_id, kind, seq_in_run),
        KEY idx_artifact_run_time (run_id, created_at_ms),
        KEY idx_artifact_sha256 (sha256),
        CONSTRAINT fk_artifact_run
          FOREIGN KEY (run_id) REFERENCES magent_run(run_id)
          ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
      `,
      `
      CREATE TABLE IF NOT EXISTS magent_message (
        message_id       BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        run_id           CHAR(36) NOT NULL,
        seq_in_run       INT UNSIGNED NOT NULL,
        role             ENUM('human','gpt') NOT NULL,
        value_text       MEDIUMTEXT NOT NULL,
        value_is_image   TINYINT(1) NOT NULL,
        timing_start_ms  BIGINT NULL,
        timing_end_ms    BIGINT NULL,
        timing_cost_ms   INT NULL,
        screenshot_context_json JSON NULL,
        screenshot_artifact_id  CHAR(36) NULL,
        som_artifact_id         CHAR(36) NULL,
        raw_json         JSON NULL,
        created_at_ms    BIGINT NOT NULL,
        UNIQUE KEY uq_msg_run_seq (run_id, seq_in_run),
        KEY idx_msg_run_time (run_id, timing_start_ms),
        CONSTRAINT fk_msg_run
          FOREIGN KEY (run_id) REFERENCES magent_run(run_id)
          ON DELETE CASCADE,
        CONSTRAINT fk_msg_screenshot
          FOREIGN KEY (screenshot_artifact_id) REFERENCES magent_artifact(artifact_id)
          ON DELETE SET NULL,
        CONSTRAINT fk_msg_som
          FOREIGN KEY (som_artifact_id) REFERENCES magent_artifact(artifact_id)
          ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
      `,
      `
      CREATE TABLE IF NOT EXISTS magent_action (
        action_id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        message_id         BIGINT UNSIGNED NOT NULL,
        step_index         INT UNSIGNED NOT NULL,
        action_type        VARCHAR(64) NOT NULL,
        thought            MEDIUMTEXT NULL,
        reflection         MEDIUMTEXT NULL,
        action_inputs_json JSON NULL,
        content_text       MEDIUMTEXT NULL,
        start_box          VARCHAR(64) NULL,
        end_box            VARCHAR(64) NULL,
        key_str            VARCHAR(128) NULL,
        direction          VARCHAR(16) NULL,
        created_at_ms      BIGINT NOT NULL,
        UNIQUE KEY uq_action_msg_step (message_id, step_index),
        KEY idx_action_type (action_type),
        CONSTRAINT fk_action_msg
          FOREIGN KEY (message_id) REFERENCES magent_message(message_id)
          ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
      `,
    ],
  },
  {
    version: 2,
    name: 'widen_action_aux_columns',
    statements: [
      `
      ALTER TABLE magent_action
        MODIFY start_box TEXT NULL,
        MODIFY end_box TEXT NULL,
        MODIFY key_str TEXT NULL,
        MODIFY direction VARCHAR(64) NULL;
      `,
    ],
  },
  {
    version: 3,
    name: 'widen_session_name',
    statements: [
      `
      ALTER TABLE magent_session
        MODIFY name TEXT NOT NULL;
      `,
    ],
  },
];

export async function ensureRecordsSchema(pool: Pool) {
  const connection = await pool.getConnection();
  try {
    await connection.query(`
      CREATE TABLE IF NOT EXISTS magent_schema_migrations (
        version INT PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        applied_at_ms BIGINT NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    type MigrationRow = RowDataPacket & { version: number };

    const [rows] = await connection.query<MigrationRow[]>(
      'SELECT version FROM magent_schema_migrations',
    );
    const applied = new Set((rows || []).map((r) => r.version));

    for (const migration of MIGRATIONS) {
      if (applied.has(migration.version)) {
        continue;
      }

      logger.info(
        `[records][schema] applying migration v${migration.version} (${migration.name})`,
      );

      await connection.beginTransaction();
      try {
        for (const statement of migration.statements) {
          await connection.query(statement);
        }

        await connection.query(
          'INSERT INTO magent_schema_migrations (version, name, applied_at_ms) VALUES (?, ?, ?)',
          [migration.version, migration.name, Date.now()],
        );

        await connection.commit();
      } catch (error) {
        await connection.rollback();
        throw error;
      }
    }

    logger.info('[records][schema] ready');
  } finally {
    connection.release();
  }
}
