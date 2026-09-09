/**
 * A tiny Supabase test double.
 *
 * It records every table operation and answers from a handler the test
 * supplies, so characterization tests can assert what Home Flow writes
 * without a database.
 */
export type FakeOp = {
  table: string;
  op: "select" | "insert" | "update" | "delete";
  payload?: unknown;
  filters: { kind: string; column?: string; value?: unknown }[];
};

export type FakeResult = { data: unknown; error: { message: string } | null };

export type FakeHandler = (op: FakeOp) => FakeResult;

class Builder implements PromiseLike<FakeResult> {
  constructor(
    private readonly op: FakeOp,
    private readonly handler: FakeHandler,
  ) {}

  private filter(kind: string, column?: string, value?: unknown) {
    this.op.filters.push({ kind, column, value });
    return this;
  }

  select(_columns?: string) {
    if (this.op.op === "select") this.op.filters.push({ kind: "select", value: _columns });
    return this;
  }
  insert(payload: unknown) {
    this.op.op = "insert";
    this.op.payload = payload;
    return this;
  }
  upsert(payload: unknown, options?: unknown) {
    this.op.op = "insert";
    this.op.payload = payload;
    this.op.filters.push({ kind: "upsert", value: options });
    return this;
  }
  update(payload: unknown) {
    this.op.op = "update";
    this.op.payload = payload;
    return this;
  }
  delete() {
    this.op.op = "delete";
    return this;
  }
  eq(column: string, value: unknown) {
    return this.filter("eq", column, value);
  }
  neq(column: string, value: unknown) {
    return this.filter("neq", column, value);
  }
  is(column: string, value: unknown) {
    return this.filter("is", column, value);
  }
  in(column: string, value: unknown) {
    return this.filter("in", column, value);
  }
  lte(column: string, value: unknown) {
    return this.filter("lte", column, value);
  }
  order(column: string, value?: unknown) {
    return this.filter("order", column, value);
  }
  limit(value: number) {
    return this.filter("limit", undefined, value);
  }
  maybeSingle() {
    return Promise.resolve(this.handler(this.op));
  }
  single() {
    return Promise.resolve(this.handler(this.op));
  }
  then<A, B = never>(
    onfulfilled?: ((value: FakeResult) => A | PromiseLike<A>) | null,
    onrejected?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    return Promise.resolve(this.handler(this.op)).then(onfulfilled, onrejected);
  }
}

export function createFakeSupabase(handler: FakeHandler = () => ({ data: null, error: null })) {
  const ops: FakeOp[] = [];
  const uploads: { bucket: string; path: string }[] = [];
  const client = {
    ops,
    uploads,
    from(table: string) {
      const op: FakeOp = { table, op: "select", filters: [] };
      ops.push(op);
      return new Builder(op, handler);
    },
    storage: {
      from(bucket: string) {
        return {
          upload: async (path: string) => {
            uploads.push({ bucket, path });
            return { data: { path }, error: null };
          },
          createSignedUrl: async (path: string) => ({
            data: { signedUrl: `https://signed.test/${bucket}/${path}` },
            error: null,
          }),
        };
      },
    },
  };
  return client;
}

export function opsFor(client: { ops: FakeOp[] }, table: string, op?: FakeOp["op"]) {
  return client.ops.filter((entry) => entry.table === table && (!op || entry.op === op));
}