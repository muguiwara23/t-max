// SQLite para la app (lo mismo que expo-sqlite en iPad/Android). Una conexión por base, protegida con un Mutex:
// así BEGIN/COMMIT de una transacción siempre van por la misma conexión.
use std::collections::HashMap;
use std::sync::Mutex;

use rusqlite::types::{Value, ValueRef};
use rusqlite::{params_from_iter, Connection};
use serde_json::{Map, Number, Value as J};
use tauri::{AppHandle, Manager, State};

#[derive(Default)]
pub struct Dbs(Mutex<HashMap<String, Connection>>);

fn to_sql(v: &J) -> Value {
    match v {
        J::Null => Value::Null,
        J::Bool(b) => Value::Integer(*b as i64),
        J::Number(n) => {
            if let Some(i) = n.as_i64() {
                Value::Integer(i)
            } else {
                Value::Real(n.as_f64().unwrap_or(0.0))
            }
        }
        J::String(s) => Value::Text(s.clone()),
        other => Value::Text(other.to_string()),
    }
}

fn to_json(v: ValueRef) -> J {
    match v {
        ValueRef::Null => J::Null,
        ValueRef::Integer(i) => J::Number(i.into()),
        ValueRef::Real(f) => Number::from_f64(f).map(J::Number).unwrap_or(J::Null),
        ValueRef::Text(t) => J::String(String::from_utf8_lossy(t).into_owned()),
        ValueRef::Blob(b) => J::String(String::from_utf8_lossy(b).into_owned()),
    }
}

fn with<T>(dbs: &State<Dbs>, name: &str, f: impl FnOnce(&Connection) -> rusqlite::Result<T>) -> Result<T, String> {
    let map = dbs.0.lock().map_err(|e| e.to_string())?;
    let conn = map.get(name).ok_or_else(|| format!("base {name} no abierta"))?;
    f(conn).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn db_open(app: AppHandle, dbs: State<Dbs>, name: String) -> Result<String, String> {
    let mut map = dbs.0.lock().map_err(|e| e.to_string())?;
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(&name);
    if !map.contains_key(&name) {
        let conn = Connection::open(&path).map_err(|e| e.to_string())?;
        conn.busy_timeout(std::time::Duration::from_secs(10)).map_err(|e| e.to_string())?;
        map.insert(name.clone(), conn);
    }
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn db_exec(dbs: State<Dbs>, name: String, sql: String) -> Result<(), String> {
    with(&dbs, &name, |c| c.execute_batch(&sql))
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunResult {
    changes: usize,
    last_insert_row_id: i64,
}

#[tauri::command]
pub fn db_run(dbs: State<Dbs>, name: String, sql: String, params: Vec<J>) -> Result<RunResult, String> {
    with(&dbs, &name, |c| {
        let mut st = c.prepare_cached(&sql)?;
        let changes = st.execute(params_from_iter(params.iter().map(to_sql)))?;
        Ok(RunResult { changes, last_insert_row_id: c.last_insert_rowid() })
    })
}

#[tauri::command]
pub fn db_all(dbs: State<Dbs>, name: String, sql: String, params: Vec<J>, first: bool) -> Result<Vec<Map<String, J>>, String> {
    with(&dbs, &name, |c| {
        let mut st = c.prepare_cached(&sql)?;
        let cols: Vec<String> = st.column_names().into_iter().map(|s| s.to_string()).collect();
        let mut rows = st.query(params_from_iter(params.iter().map(to_sql)))?;
        let mut out = Vec::new();
        while let Some(r) = rows.next()? {
            let mut m = Map::new();
            for (i, name) in cols.iter().enumerate() {
                m.insert(name.clone(), to_json(r.get_ref(i)?));
            }
            out.push(m);
            if first {
                break;
            }
        }
        Ok(out)
    })
}
