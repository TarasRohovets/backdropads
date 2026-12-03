-- Analyze image / video: Claude describes what happens in a picture or clip the user adds. Each analysis is kept
-- (like saved prompts) so it can be reused: as a prompt in Create and Flows, or as a card in a flow.
CREATE TABLE IF NOT EXISTS backdropads.media_analyses (
    id           TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES backdropads.workspaces(id) ON DELETE CASCADE,
    user_id      TEXT NOT NULL REFERENCES backdropads.users(id) ON DELETE CASCADE,
    created_at   TIMESTAMPTZ NOT NULL,
    data         JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_media_analyses_workspace ON backdropads.media_analyses (workspace_id, created_at DESC);
