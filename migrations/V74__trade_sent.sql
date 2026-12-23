-- How many fills each tradoor account has had counted, ever: past a limit no more
-- are taken from it. Kept as a number, so no send has to count the rows.
CREATE TABLE trade_sent (
    owner TEXT PRIMARY KEY,
    fills BIGINT NOT NULL
);
INSERT INTO trade_sent (owner, fills)
    SELECT a.owner, count(*) FROM trade_fill f JOIN trade_account a USING (venue, network, account) GROUP BY a.owner;
