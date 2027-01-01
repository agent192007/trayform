import { decodeProject, encodeProject } from "./project.mjs";

const database = "trayform-projects";
const activeKey = "active";
const defaultName = "Untitled project";
const maxNameLength = 80;

function connect() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(database, 1);
    let blocked = false;
    request.onupgradeneeded = () => {
      request.result.createObjectStore("projects", { keyPath: "id" });
      request.result.createObjectStore("settings");
    };
    request.onblocked = () => {
      blocked = true;
      reject(new Error("Close other Trayform tabs to open My Projects."));
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) return db.close();
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

function result(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function transaction(db, mode, run) {
  const tx = db.transaction(["projects", "settings"], mode);
  const completion = new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () =>
      reject(tx.error ?? new Error("Project save was interrupted."));
  });
  try {
    const [value] = await Promise.all([
      run(tx.objectStore("projects"), tx.objectStore("settings")),
      completion,
    ]);
    return value;
  } catch (error) {
    try {
      tx.abort();
    } catch {
      // The browser may have already aborted the transaction.
    }
    throw error;
  }
}

function validateName(name) {
  const clean = typeof name === "string" ? name.trim() : "";
  if (!clean || clean.length > maxNameLength)
    throw new Error(
      `Enter a project name between 1 and ${maxNameLength} characters.`,
    );
  return clean;
}

const validatedLayout = (layout) => decodeProject(encodeProject(layout));

function newRecord(name, layout) {
  return {
    id: Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join(""),
    name,
    layout,
    updatedAt: Date.now(),
    revision: 1,
  };
}

const recentFirst = (a, b) =>
  b.updatedAt - a.updatedAt || a.name.localeCompare(b.name);

class LibraryConflictError extends Error {
  constructor(message) {
    super(message);
    this.name = "LibraryConflictError";
    this.code = "PROJECT_CONFLICT";
  }
}

async function current(projects, record, checkRevision = true) {
  const stored = await result(projects.get(record.id));
  if (!stored)
    throw new LibraryConflictError("This project was deleted in another tab.");
  if (checkRevision && stored.revision !== record.revision)
    throw new LibraryConflictError("This project changed in another tab.");
  return stored;
}

async function storeActive(projects, settings, record) {
  await Promise.all([
    result(projects.add(record)),
    result(settings.put(record.id, activeKey)),
  ]);
  return record;
}

function readLegacy() {
  const saved = localStorage.getItem("trayform");
  if (saved === null) return null;
  try {
    return decodeProject(saved);
  } catch (cause) {
    throw new Error("The previous browser save could not be read.", { cause });
  }
}

export async function openLibrary(fresh) {
  const db = await connect();
  const mutate = (run) => transaction(db, "readwrite", run);
  let opened;
  try {
    opened = await mutate(async (projects, settings) => {
      const id = await result(settings.get(activeKey));
      const stored = id === undefined ? null : await result(projects.get(id));
      if (stored) return { active: stored, openedNew: false };
      const [latest] = (await result(projects.getAll())).sort(recentFirst);
      if (latest) {
        await result(settings.put(latest.id, activeKey));
        return { active: latest, openedNew: false };
      }
      // Leave the original browser save intact. The active ID is written in
      // the same transaction as the first project, so migration runs once.
      const legacy = id === undefined ? readLegacy() : null;
      const active = await storeActive(
        projects,
        settings,
        newRecord(
          legacy ? "Recovered project" : defaultName,
          legacy ?? fresh(),
        ),
      );
      return { active, openedNew: legacy === null };
    });
  } catch (error) {
    db.close();
    throw error;
  }

  function update(record, changes) {
    return mutate(async (projects) => {
      const stored = await current(projects, record);
      const next = {
        ...stored,
        ...changes,
        updatedAt: Math.max(Date.now(), stored.updatedAt + 1),
        revision: stored.revision + 1,
      };
      await result(projects.put(next));
      return next;
    });
  }

  return {
    ...opened,
    list: () =>
      transaction(db, "readonly", async (projects) =>
        (await result(projects.getAll())).sort(recentFirst),
      ),
    save: async (record, layout) =>
      update(record, { layout: validatedLayout(layout) }),
    create: async (name, layout) => {
      const record = newRecord(validateName(name), validatedLayout(layout));
      return mutate((projects, settings) =>
        storeActive(projects, settings, record),
      );
    },
    open: (record) =>
      mutate(async (projects, settings) => {
        const stored = await current(projects, record, false);
        await result(settings.put(stored.id, activeKey));
        return stored;
      }),
    rename: async (record, name) =>
      update(record, { name: validateName(name) }),
    duplicate: (record, name) =>
      mutate(async (projects, settings) => {
        const stored = await current(projects, record);
        const suffix = " (copy)";
        const copyName =
          name ??
          stored.name.slice(0, maxNameLength - suffix.length).trimEnd() +
            suffix;
        return storeActive(
          projects,
          settings,
          newRecord(validateName(copyName), stored.layout),
        );
      }),
    remove: (record) =>
      mutate(async (projects, settings) => {
        await current(projects, record);
        await result(projects.delete(record.id));
        const id = await result(settings.get(activeKey));
        if (id !== undefined && id !== record.id) {
          const stored = await result(projects.get(id));
          if (stored) return { active: stored, openedNew: false };
        }
        const [latest] = (await result(projects.getAll())).sort(recentFirst);
        if (!latest) {
          const active = await storeActive(
            projects,
            settings,
            newRecord(defaultName, fresh()),
          );
          return { active, openedNew: true };
        }
        await result(settings.put(latest.id, activeKey));
        return { active: latest, openedNew: false };
      }),
  };
}
