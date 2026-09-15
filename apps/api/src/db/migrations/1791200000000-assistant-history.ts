import { MigrationInterface, QueryRunner } from 'typeorm';

export class AssistantHistory1791200000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS assistant_conversations (
        id uuid PRIMARY KEY,
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role_mode text NOT NULL CHECK (role_mode IN ('STUDENT', 'INSTRUCTOR', 'ADMIN')),
        title text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );

      CREATE INDEX IF NOT EXISTS idx_assistant_conversations_user_role
        ON assistant_conversations(user_id, role_mode, updated_at DESC);

      CREATE TABLE IF NOT EXISTS assistant_messages (
        id uuid PRIMARY KEY,
        conversation_id uuid NOT NULL REFERENCES assistant_conversations(id) ON DELETE CASCADE,
        role text NOT NULL CHECK (role IN ('user', 'assistant')),
        text text NOT NULL,
        attachment_name text,
        provider text,
        suggested_courses jsonb,
        proposal jsonb,
        executed_message text,
        created_at timestamptz NOT NULL DEFAULT now()
      );

      CREATE INDEX IF NOT EXISTS idx_assistant_messages_conversation
        ON assistant_messages(conversation_id, created_at ASC);
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS idx_assistant_messages_conversation;
      DROP TABLE IF EXISTS assistant_messages;
      DROP INDEX IF EXISTS idx_assistant_conversations_user_role;
      DROP TABLE IF EXISTS assistant_conversations;
    `);
  }
}
