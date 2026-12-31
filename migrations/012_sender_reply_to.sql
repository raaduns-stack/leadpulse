-- Persist the sender-level Reply-To address; NULL falls back to sender_email.
ALTER TABLE campaign_senders ADD COLUMN IF NOT EXISTS reply_to_email VARCHAR(255);
