// src/lib/serialize.ts
type AnyObj = Record<string, any>;

export function toSerializable<T>(value: T): T {
  const seen = new WeakSet<object>();
  return _ser(value, seen) as T;
}

function _ser(v: any, seen: WeakSet<object>): any {
  if (v == null) return v;

  const t = typeof v;

  // Primitives
  if (t === 'string' || t === 'number' || t === 'boolean') return v;
  if (t === 'bigint') return v.toString(); // JSON-safe
  if (v instanceof URL) return v.toString();

  // Dates → ISO
  if (v instanceof Date) return v.toISOString();

  // Firestore Timestamp (admin/web) – two common shapes:
  //  A) { seconds:number, nanoseconds:number, toMillis():fn }
  //  B) { toDate():fn } only (rare/custom wrappers)
  if (isTimestampSecondsNanos(v)) {
    return { _seconds: v.seconds, _nanoseconds: v.nanoseconds };
    // (keeps compatibility with toDateSafe that accepts _seconds/_nanoseconds)
  }
  if (isTimestampToDateOnly(v)) {
    try {
      const d = v.toDate();
      if (d instanceof Date && !Number.isNaN(d.getTime())) {
        // We could compute seconds/nanos; ISO is also fine for your `toDateSafe`.
        // const ms = d.getTime();
        // return { _seconds: Math.floor(ms / 1000), _nanoseconds: (ms % 1000) * 1e6 };
        return d.toISOString();
      }
    } catch { /* fallthrough */ }
  }

  // Firestore GeoPoint (admin/web)
  if (isGeoPoint(v)) {
    const lat = v.latitude ?? v._lat ?? v.lat;
    const lng = v.longitude ?? v._long ?? v.lng;
    return { _lat: lat, _long: lng };
  }

  // Firestore refs / FieldValue → drop
  if (isRef(v) || isFieldValue(v)) return undefined;

  // Firestore snapshots → { id, ...data }
  if (isDocSnapshot(v)) {
    const data = v.data?.() ?? {};
    return { id: v.id, ..._ser(data, seen) };
  }
  if (isQueryDocSnapshot(v)) {
    const data = v.data?.() ?? {};
    return { id: v.id, ..._ser(data, seen) };
  }

  // Collections
  if (Array.isArray(v)) return v.map((x) => _ser(x, seen));
  if (v instanceof Set) return Array.from(v).map((x) => _ser(x, seen));
  if (v instanceof Map) {
    const obj: AnyObj = {};
    for (const [k, val] of v.entries()) obj[String(k)] = _ser(val, seen);
    return obj;
  }

  // Prevent cycles
  if (typeof v === 'object') {
    if (seen.has(v)) return undefined;
    seen.add(v);

    // Plain object copy (no null-proto)
    const out: AnyObj = {};
    for (const [k, val] of Object.entries(v)) {
      const s = _ser(val, seen);
      if (s !== undefined) out[k] = s;
    }
    return out;
  }

  // Fallback: return as-is (functions/symbols will be dropped by JSON.stringify anyway)
  return v;
}

/* ------------------------ Type guards ------------------------ */

function isTimestampSecondsNanos(x: any): x is {
  seconds: number; nanoseconds: number; toMillis?: () => number;
} {
  return !!x &&
    typeof x.seconds === 'number' &&
    typeof x.nanoseconds === 'number' &&
    // Many Timestamp impls expose toMillis(); we don't strictly require it.
    true;
}

function isTimestampToDateOnly(x: any): x is { toDate: () => Date } {
  return !!x && typeof x.toDate === 'function' &&
    (typeof x.seconds !== 'number' || typeof x.nanoseconds !== 'number');
}

function isGeoPoint(x: any): boolean {
  return !!x && (('latitude' in x && 'longitude' in x) || ('_lat' in x && '_long' in x));
}

function isRef(x: any): boolean {
  // DocumentReference / CollectionReference (admin/web tend to have .path/.id and read/write methods)
  return !!x &&
    typeof x.path === 'string' &&
    typeof x.id === 'string' &&
    (typeof x.get === 'function' || typeof x.set === 'function');
}

function isFieldValue(x: any): boolean {
  // Admin/web FieldValue often has an identifiable internal marker
  return !!x && (typeof x.isEqual === 'function' || typeof x._methodName === 'string');
}

function isDocSnapshot(x: any): boolean {
  return !!x &&
    typeof x.id === 'string' &&
    typeof x.exists === 'boolean' &&
    typeof x.data === 'function' &&
    !!x.ref;
}

function isQueryDocSnapshot(x: any): boolean {
  // QueryDocumentSnapshot has id + data() but no `exists`
  return !!x &&
    typeof x.id === 'string' &&
    typeof x.data === 'function' &&
    !!x.ref &&
    typeof x.exists === 'undefined';
}
