-- Ad copy: captions, ad text, product-page text and hashtags Claude wrote for an image or clip, for one platform.
CREATE TABLE IF NOT EXISTS backdropads.ad_copies (
    id           TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES backdropads.workspaces(id) ON DELETE CASCADE,
    user_id      TEXT NOT NULL REFERENCES backdropads.users(id) ON DELETE CASCADE,
    created_at   TIMESTAMPTZ NOT NULL,
    data         JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_ad_copies_workspace ON backdropads.ad_copies (workspace_id, created_at DESC);
