-- YARD BUILD AI — administrator management bootstrap
-- TEST branch only. Adds the second administrator as a pending invitation.
INSERT OR IGNORE INTO admin_allowlist (email, role, status, created_by)
VALUES ('syli010766@gmail.com', 'admin', 'pending', 't35794562262@gmail.com');
