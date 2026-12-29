/**
 * A small in-memory stand-in for the parts of the Admin Firestore API that the
 * data layer uses, so tests can assert on resulting state. Transactions apply
 * their writes only on success and, like Firestore, refuse a read after a write.
 */
type Data = Record<string, unknown>;

interface Ref {
  id: string;
  path: string;
  collection: (name: string) => unknown;
  get: () => Promise<Snapshot>;
  set: (data: Data, options?: unknown) => Promise<void>;
  delete: () => Promise<void>;
}

interface Snapshot {
  id: string;
  ref: Ref;
  exists: boolean;
  data: () => Data | undefined;
  get: (field: string) => unknown;
}

interface FakeTransaction {
  get: <R>(target: { get: () => Promise<R> }) => Promise<R>;
  getAll: (...refs: Ref[]) => Promise<Snapshot[]>;
  set: (ref: Ref, data: Data, options?: unknown) => void;
  create: (ref: Ref, data: Data) => void;
  delete: (ref: Ref) => void;
}

/** Merge and other `set` options aren't modeled, so fail loudly rather than overwrite. */
function assertNoSetOptions(options: unknown) {
  if (options !== undefined) throw new Error("fake Firestore: set options are not supported");
}

export function createFakeFirestore() {
  const docs = new Map<string, Data>();
  /** How many deletes each committed write batch held. */
  const batchSizes: number[] = [];
  let nextId = 1;
  let commitError: Error | null = null;

  function snapshot(ref: Ref): Snapshot {
    const data = docs.get(ref.path);
    return {
      id: ref.id,
      ref,
      exists: data !== undefined,
      data: () => (data ? { ...data } : undefined),
      get: (field: string) => data?.[field],
    };
  }

  function makeRef(path: string): Ref {
    const ref: Ref = {
      id: path.slice(path.lastIndexOf("/") + 1),
      path,
      collection: (name: string) => collection(`${path}/${name}`),
      get: async () => snapshot(ref),
      set: async (data: Data, options?: unknown) => {
        assertNoSetOptions(options);
        docs.set(path, data);
      },
      delete: async () => void docs.delete(path),
    };
    return ref;
  }

  function makeQuery(path: string, filters: [string, unknown][], order?: [string, "asc" | "desc"]) {
    return {
      where: (field: string, _op: "==", value: unknown) =>
        makeQuery(path, [...filters, [field, value]], order),
      orderBy: (field: string, direction: "asc" | "desc" = "asc") =>
        makeQuery(path, filters, [field, direction]),
      get: async () => {
        const found = [...docs.keys()]
          .filter((key) => key.slice(0, key.lastIndexOf("/")) === path)
          .filter((key) => filters.every(([field, value]) => docs.get(key)?.[field] === value))
          .map((key) => snapshot(makeRef(key)));
        if (order) {
          const [field, direction] = order;
          const sign = direction === "desc" ? -1 : 1;
          found.sort((a, b) => sign * (Number(a.get(field)) - Number(b.get(field))));
        }
        return { docs: found, empty: found.length === 0 };
      },
    };
  }

  function collection(path: string) {
    return {
      ...makeQuery(path, []),
      doc: (id?: string) => makeRef(`${path}/${id ?? `auto-${nextId++}`}`),
    };
  }

  async function runTransaction<T>(fn: (transaction: FakeTransaction) => Promise<T>): Promise<T> {
    const writes: (() => void)[] = [];
    const assertNoWrites = () => {
      if (writes.length > 0) throw new Error("fake Firestore: read after write in a transaction");
    };
    const transaction: FakeTransaction = {
      get: async <R>(target: { get: () => Promise<R> }): Promise<R> => {
        assertNoWrites();
        return target.get();
      },
      getAll: async (...refs: Ref[]) => {
        assertNoWrites();
        return refs.map(snapshot);
      },
      set: (ref: Ref, data: Data, options?: unknown) => {
        assertNoSetOptions(options);
        writes.push(() => docs.set(ref.path, data));
      },
      create: (ref: Ref, data: Data) =>
        void writes.push(() => {
          if (docs.has(ref.path)) throw new Error(`fake Firestore: ${ref.path} already exists`);
          docs.set(ref.path, data);
        }),
      delete: (ref: Ref) => void writes.push(() => docs.delete(ref.path)),
    };
    const result = await fn(transaction);
    if (commitError) {
      const error = commitError;
      commitError = null;
      throw error;
    }
    writes.forEach((write) => write());
    return result;
  }
  const db = {
    collection,
    runTransaction,
    getAll: async (...refs: Ref[]) => refs.map(snapshot),
    batch: () => {
      const paths: string[] = [];
      return {
        delete: (ref: Ref) => void paths.push(ref.path),
        commit: async () => {
          batchSizes.push(paths.length);
          paths.forEach((path) => docs.delete(path));
        },
      };
    },
  };

  return {
    db,
    docs,
    batchSizes,
    /** The next transaction runs its callback, then throws without applying its writes. */
    failNextCommit: (error = new Error("fake Firestore: commit failed")) => {
      commitError = error;
    },
    reset: () => {
      commitError = null;
      docs.clear();
      batchSizes.length = 0;
      nextId = 1;
    },
  };
}

/** A shared instance, so a `vi.mock` factory and its test see the same data. */
export const fake = createFakeFirestore();
