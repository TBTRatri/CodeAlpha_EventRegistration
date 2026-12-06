const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const app = express();
const PORT = 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Connect to SQLite database
const db = new sqlite3.Database('./events.db');

// Create Events and Registrations tables + sample events
db.serialize(() => {
  db.run(`
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      date TEXT NOT NULL,
      location TEXT NOT NULL,
      capacity INTEGER NOT NULL
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS registrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER NOT NULL,
      user_name TEXT NOT NULL,
      user_email TEXT NOT NULL,
      status TEXT DEFAULT 'confirmed',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (event_id) REFERENCES events(id)
    )
  `);

  // Insert sample events only if the events table is empty
  db.get('SELECT COUNT(*) AS count FROM events', (err, row) => {
    if (!err && row.count === 0) {
      const stmt = db.prepare(
        'INSERT INTO events (title, description, date, location, capacity) VALUES (?, ?, ?, ?, ?)'
      );
      stmt.run(
        'Tech Career & Backend Bootcamp',
        'Hands-on workshop covering Node.js, REST APIs, and database design.',
        '2026-12-20',
        'Dhaka Innovation Hub',
        50
      );
      stmt.run(
        'Open Source Hackathon 2026',
        'Build real-world software solutions in teams and pitch to industry mentors.',
        '2026-12-28',
        'BRAC University Auditorium',
        100
      );
      stmt.run(
        'Cloud & DevOps Fundamentals',
        'Learn Git workflows, CI/CD pipelines, and deploying web apps.',
        '2027-01-05',
        'Online (Zoom Live)',
        150
      );
      stmt.finalize();
    }
  });
});

// 1. GET /api/events -> List all events with current registration count
app.get('/api/events', (req, res) => {
  const query = `
    SELECT e.*,
      (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id AND r.status = 'confirmed') AS registered_count
    FROM events e
    ORDER BY e.date ASC
  `;
  db.all(query, [], (err, rows) => {
    if (err) return res.status(500).json({ error: 'Failed to fetch events' });
    res.json(rows);
  });
});

// 2. GET /api/events/:id -> View single event details
app.get('/api/events/:id', (req, res) => {
  const query = `
    SELECT e.*,
      (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id AND r.status = 'confirmed') AS registered_count
    FROM events e
    WHERE e.id = ?
  `;
  db.get(query, [req.params.id], (err, row) => {
    if (err) return res.status(500).json({ error: 'Database error' });
    if (!row) return res.status(404).json({ error: 'Event not found' });
    res.json(row);
  });
});

// 3. POST /api/events -> Organizer endpoint to create a new event
app.post('/api/events', (req, res) => {
  const { title, description, date, location, capacity } = req.body;
  if (!title || !description || !date || !location || !capacity) {
    return res.status(400).json({ error: 'All event fields are required.' });
  }

  db.run(
    'INSERT INTO events (title, description, date, location, capacity) VALUES (?, ?, ?, ?, ?)',
    [title, description, date, location, Number(capacity)],
    function (err) {
      if (err) return res.status(500).json({ error: 'Failed to create event' });
      res.status(201).json({ id: this.lastID, message: 'Event created successfully' });
    }
  );
});

// 4. POST /api/registrations -> Submit registration form for an event
app.post('/api/registrations', (req, res) => {
  const { event_id, user_name, user_email } = req.body;
  if (!event_id || !user_name || !user_email) {
    return res.status(400).json({ error: 'Event, name, and email are required.' });
  }

  // Check event capacity and duplicate registration
  db.get('SELECT capacity FROM events WHERE id = ?', [event_id], (err, event) => {
    if (err || !event) return res.status(404).json({ error: 'Event not found.' });

    db.get(
      "SELECT COUNT(*) AS count FROM registrations WHERE event_id = ? AND status = 'confirmed'",
      [event_id],
      (countErr, countRow) => {
        if (countRow.count >= event.capacity) {
          return res.status(400).json({ error: 'Sorry, this event is already full.' });
        }

        db.get(
          "SELECT id FROM registrations WHERE event_id = ? AND user_email = ? AND status = 'confirmed'",
          [event_id, user_email],
          (dupErr, existing) => {
            if (existing) {
              return res.status(400).json({ error: 'You are already registered for this event.' });
            }

            db.run(
              'INSERT INTO registrations (event_id, user_name, user_email) VALUES (?, ?, ?)',
              [event_id, user_name, user_email],
              function (insertErr) {
                if (insertErr) return res.status(500).json({ error: 'Registration failed.' });
                res.status(201).json({
                  registrationId: this.lastID,
                  message: 'Registration confirmed!',
                });
              }
            );
          }
        );
      }
    );
  });
});

// 5. GET /api/registrations -> View all registrations (or filter by ?email=...)
app.get('/api/registrations', (req, res) => {
  const { email } = req.query;
  let query = `
    SELECT r.id, r.user_name, r.user_email, r.status, r.created_at,
           e.title AS event_title, e.date AS event_date, e.location AS event_location
    FROM registrations r
    JOIN events e ON r.event_id = e.id
  `;
  const params = [];

  if (email) {
    query += ' WHERE r.user_email = ?';
    params.push(email);
  }
  query += ' ORDER BY r.id DESC';

  db.all(query, params, (err, rows) => {
    if (err) return res.status(500).json({ error: 'Failed to load registrations' });
    res.json(rows);
  });
});

// 6. DELETE /api/registrations/:id -> Cancel a registration
app.delete('/api/registrations/:id', (req, res) => {
  db.run(
    "UPDATE registrations SET status = 'cancelled' WHERE id = ?",
    [req.params.id],
    function (err) {
      if (err) return res.status(500).json({ error: 'Failed to cancel registration' });
      if (this.changes === 0) return res.status(404).json({ error: 'Registration not found' });
      res.json({ message: 'Registration cancelled successfully.' });
    }
  );
});

app.listen(PORT, () => {
  console.log(`Event Registration server running at http://localhost:${PORT}`);
});