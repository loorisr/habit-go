package db

import (
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"

	_ "modernc.org/sqlite"
)

func Open(dbPath string) (*sql.DB, error) {
	if dbPath == "" {
		dbPath = "data/habits.db"
	}
	dir := filepath.Dir(dbPath)
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	// C14: pragmas go in the DSN so every pooled connection gets them. Executed once on
	// a single connection, foreign_keys (and so ON DELETE CASCADE) silently stopped
	// applying as soon as database/sql opened a new connection.
	// The path is escaped so that "?" or "#" in it is not read as the query (3.).
	// temp_store(MEMORY): the scratch image has no writable /tmp for large sorts (1.6).
	dsn := "file:" + (&url.URL{Path: dbPath}).EscapedPath() + "?" + strings.Join([]string{
		"_pragma=journal_mode(WAL)",
		"_pragma=foreign_keys(1)",
		"_pragma=busy_timeout(5000)",
		"_pragma=synchronous(NORMAL)",
		"_pragma=temp_store(MEMORY)",
	}, "&")
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, err
	}
	// single connection for modernc sqlite to avoid busy errors
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)
	if err := db.Ping(); err != nil {
		db.Close()
		return nil, err
	}
	if err := Migrate(db); err != nil {
		db.Close()
		return nil, err
	}
	return db, nil
}

func Migrate(db *sql.DB) error {
	stmts := []string{
		`CREATE TABLE IF NOT EXISTS habits (
			id TEXT PRIMARY KEY,
			name TEXT NOT NULL,
			group_name TEXT NOT NULL DEFAULT '',
			type TEXT NOT NULL CHECK(type IN ('boolean','numerical')),
			goal_value REAL NOT NULL,
			goal_period TEXT NOT NULL CHECK(goal_period IN ('daily','weekly','monthly')),
			is_negative INTEGER NOT NULL DEFAULT 0,
			unit TEXT NOT NULL DEFAULT '',
			archived_at TEXT,
			created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
			updated_at TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_habits_archived ON habits(archived_at);`,
		`CREATE INDEX IF NOT EXISTS idx_habits_group ON habits(group_name);`,
		`CREATE TABLE IF NOT EXISTS entries (
			id TEXT PRIMARY KEY,
			habit_id TEXT NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
			date TEXT NOT NULL,
			value REAL NOT NULL,
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			UNIQUE(habit_id, date)
		);`,
		`CREATE INDEX IF NOT EXISTS idx_entries_habit_date ON entries(habit_id, date);`,
		`CREATE INDEX IF NOT EXISTS idx_entries_date ON entries(date);`,
		`CREATE TABLE IF NOT EXISTS settings (
			key TEXT PRIMARY KEY,
			value TEXT NOT NULL
		);`,
	}
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer func() {
		_ = tx.Rollback()
	}()
	for _, s := range stmts {
		if _, err := tx.Exec(s); err != nil {
			return err
		}
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	return runMigrations(db)
}

// migrations run in order, once each; PRAGMA user_version records how many have run.
// Append new ones at the end, never reorder or edit a released one.
var migrations = []func(tx *sql.Tx) error{
	// 1: the unit column for databases created before it existed, and A7: a daily
	// "don't do X" boolean habit with goal >= 1 always succeeds, even after a slip;
	// its goal becomes 0 so a slip is a failure.
	func(tx *sql.Tx) error {
		if _, err := tx.Exec(`ALTER TABLE habits ADD COLUMN unit TEXT NOT NULL DEFAULT ''`); err != nil && !isDuplicateColumnError(err) {
			return err
		}
		_, err := tx.Exec(`UPDATE habits SET goal_value=0 WHERE is_negative=1 AND type='boolean' AND goal_period='daily'`)
		return err
	},
}

func runMigrations(db *sql.DB) error {
	var version int
	if err := db.QueryRow(`PRAGMA user_version`).Scan(&version); err != nil {
		return err
	}
	for i := version; i < len(migrations); i++ {
		tx, err := db.Begin()
		if err != nil {
			return err
		}
		if err := migrations[i](tx); err != nil {
			_ = tx.Rollback()
			return fmt.Errorf("migration %d: %w", i+1, err)
		}
		if _, err := tx.Exec(fmt.Sprintf(`PRAGMA user_version=%d`, i+1)); err != nil {
			_ = tx.Rollback()
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
	}
	return nil
}

// AppSecret returns the persistent key used to derive session tokens (B2).
// It is created on first use. Changing it logs every session out.
func AppSecret(db *sql.DB) ([]byte, error) {
	var v string
	err := db.QueryRow(`SELECT value FROM settings WHERE key='app_secret'`).Scan(&v)
	if err == nil {
		return hex.DecodeString(v)
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	secret := make([]byte, 32)
	if _, err := rand.Read(secret); err != nil {
		return nil, err
	}
	if _, err := db.Exec(`INSERT INTO settings (key, value) VALUES ('app_secret', ?)`, hex.EncodeToString(secret)); err != nil {
		return nil, err
	}
	return secret, nil
}

func isDuplicateColumnError(err error) bool {
	if err == nil {
		return false
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "duplicate column") || strings.Contains(msg, "already exists")
}
