-- What rests in each exchange's order book within 1%, 2.5% and 5% of the price, in
-- whole dollars, once a minute: a bid and an ask for each depth of each exchange, in the
-- order of depth.rs, NaN where its book does not reach that far. Only days not yet
-- closed into the metric files are kept here.
CREATE TABLE depth_minute (
  coin  TEXT               NOT NULL CHECK (coin ~ '^[A-Z0-9]{1,20}$'),
  time  BIGINT             NOT NULL,
  data  DOUBLE PRECISION[] NOT NULL,
  PRIMARY KEY (coin, time)
);
CREATE INDEX depth_minute_time_idx ON depth_minute (time);
