//! On a large, already-normalized row database keep only the lightweight
//! chat outline and pending writes. Structural edits, archives and unusual
//! shapes fall back to materializing the chat store. Outlines may guide a
//! split but must never be encoded as chat bodies.
use super::*;
use crate::doc_rows::{self, row_key, RowSource};
use crate::doc_store::PreparedDoc;

pub(super) struct LazyRows {
    source: RowSource,
    outlines: ChatStore,
    pub(super) writes: ChatStore,
}

impl LazyRows {
    pub(super) fn from_view(ctx: &DbCtx, db: &Value) -> Option<Self> {
        if ctx.doc.verifies_writes() { return None; }
        let chars = db.get("characters").as_arr()?;
        let count = chars.iter().map(|c| chats_of(c).len()).sum::<usize>();
        if count < 16 && ctx.doc.size().ok().flatten().unwrap_or(0) < 4 << 20 { return None; }
        let source = RowSource::live(&ctx.kv.lock()).ok()?;
        let mut outlines = ChatStore::with_capacity(chars.len());
        for c in chars {
            let cha = c.get("chaId").as_str()?.to_owned();
            let mut rooms = HashMap::new();
            for v in chats_of(c) {
                let id = v.get("id").as_str()?.to_owned();
                source.hash(&row_key(&RowId::Chat(cha.clone(), id.clone())))?;
                if v.get("_stub").truthy() || !v.get("message").is_arr()
                    || rooms.insert(id, doc_rows::view_chat(v)).is_some() { return None; }
            }
            if outlines.insert(cha, rooms).is_some() { return None; }
        }
        Some(Self { source, outlines, writes: ChatStore::new() })
    }

    fn read(&self, ctx: &DbCtx, cha: &str, id: &str) -> DbResult<Value> {
        if let Some(body) = self.writes.get(cha).and_then(|m| m.get(id)) { return Ok(body.clone()); }
        let key = row_key(&RowId::Chat(cha.to_owned(), id.to_owned()));
        let body = self.source.read(&ctx.kv.lock(), &key, true)?;
        if body.get("id").as_str() != Some(id) || !body.get("message").is_arr() || body.get("_stub").truthy() {
            return Err("chat body does not match its row".to_owned().into());
        }
        Ok(body)
    }

    fn same_rooms(&self, view: &Value) -> bool {
        let Some(chars) = view.get("characters").as_arr() else { return false };
        if chars.len() != self.outlines.len() { return false; }
        let mut seen = HashSet::new();
        for c in chars {
            let Some(cha) = c.get("chaId").as_str() else { return false };
            let Some(rooms) = self.outlines.get(cha) else { return false };
            if !seen.insert(cha) || rooms.len() != chats_of(c).len() { return false; }
            let mut ids = HashSet::new();
            for ch in chats_of(c) {
                let Some(id) = ch.get("id").as_str() else { return false };
                if !ids.insert(id) || !rooms.contains_key(id) || ch.get("_stub").as_bool() != Some(true) || ch.has("message") {
                    return false;
                }
            }
        }
        true
    }
}

impl DbCtx {
    pub(crate) fn has_deferred_chat(&self, st: &DbState, cha: &str, id: &str) -> bool {
        st.chat_store.is_none() && st.rows_base.as_ref().is_some_and(|b| b.gen == self.doc.generation())
            && st.lazy_rows.as_ref().and_then(|r| r.outlines.get(cha)).is_some_and(|m| m.contains_key(id))
    }

    pub(crate) fn deferred_chat(&self, st: &DbState, cha: &str, id: &str) -> DbResult<Option<Value>> {
        self.refuse_if_locked()?;
        if !self.has_deferred_chat(st, cha, id) { return Ok(None); }
        st.lazy_rows.as_ref().map(|r| r.read(self, cha, id)).transpose()
    }

    pub(crate) fn stage_chat(&self, st: &mut DbState, cha: String, id: String, chat: Value) {
        if let Some(lazy) = &mut st.lazy_rows {
            lazy.writes.entry(cha).or_default().insert(id, chat);
        } else {
            st.chat_store.get_or_insert_with(HashMap::new).entry(cha).or_default().insert(id, chat);
        }
    }

    pub(super) fn persist_loaded_rows(&self, st: &mut DbState, view: &Value) -> DbResult<bool> {
        let Some(lazy) = &st.lazy_rows else { return Ok(false) };
        let started = Instant::now();
        if st.chat_store.is_some() || !st.pending_activations.is_empty() || !st.unlisted_posts.is_empty()
            || !lazy.same_rooms(view) || !archive::find_unmerged(&self.kv, view).is_empty() {
            return Ok(false);
        }
        let changes = self.rows_changes(st, view);
        if changes.everything { return Ok(false); }
        let compared = Instant::now();
        let mut store = lazy.outlines.clone();
        let mut keep = HashSet::new();
        // A name/folder change from PATCH touches only the stub. Read its
        // original body too, so the metadata cannot displace the messages.
        for (cha, rooms) in &mut store {
            for (id, slot) in rooms {
                let row = RowId::Chat(cha.clone(), id.clone());
                if changes.rows.contains(&row) {
                    *slot = lazy.read(self, cha, id)?;
                } else {
                    keep.insert(row_key(&row));
                }
            }
        }
        let merged = reassemble(view, Some(&store));
        let hydrated_at = Instant::now();
        let full = self.manifests.hydrate(&merged)?;
        let hydrated = Instant::now();
        if !find_stub_flag_loss(&full).is_empty() { return Ok(false); }
        let wanted: HashSet<String> = changes.rows.iter().map(row_key).collect();
        let split = doc_rows::split(&full, &|key| wanted.contains(key) || lazy.source.hash(key).is_none());
        // Check the actual result, including the splitter's inline fallback.
        // Every outline must be represented by exactly one retained slot.
        let mut retained = 0;
        for (key, bytes) in &split.rows {
            if keep.contains(key) {
                if bytes.is_some() { return Ok(false); }
                retained += 1;
            }
        }
        if retained != keep.len() { return Ok(false); }
        log::debug!("[Persist] lazy split ({} of {} rows encoded, {} bytes)", split.rows.iter().filter(|r| r.1.is_some()).count(), split.rows.len(), split.encoded_len());
        let prepared = PreparedDoc::from_split(split);
        let split_at = Instant::now();
        self.doc.write(&prepared).map_err(|e| DbError { message: e.to_string(), attempted_size: Some(prepared.len()) })?;
        // Rebuild only the map and the small stubs. If that cannot be done,
        // the next read decodes from the now committed document.
        let written = Instant::now();
        st.lazy_rows = LazyRows::from_view(self, &full);
        st.deferred_blob = None;
        st.rows_base = Some(RowsBase { gen: self.doc.generation(), view: view.clone(), chats: HashMap::new() });
        log::debug!("[Persist] rows: compare {} ms, rebuild {} ms, assets {} ms, split {} ms, commit {} ms, refresh {} ms",
            (compared - started).as_millis(), (hydrated_at - compared).as_millis(),
            (hydrated - hydrated_at).as_millis(), (split_at - hydrated).as_millis(),
            (written - split_at).as_millis(), written.elapsed().as_millis());
        Ok(true)
    }
}
