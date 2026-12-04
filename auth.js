/* Health Fitness — login, sign up, database saving and email.
   Database: Supabase (PostgREST + Auth), plain fetch, no libraries.
   Tables: users (id, username, email, password_hash, created_at),
   readings (id, user_id, date, steps, heart_rate, sleep_hours, calories,
   distance_km, weight_kg, created_at),
   workouts (id, user_id, type, duration_min, date, created_at).
   ------------------------------------------------------------------
   SETUP — fill in these two values with the real Supabase project
   URL and anon key (Project Settings > API in the Supabase dashboard):
   ------------------------------------------------------------------ */
var SUPABASE_URL = "https://kjndbvrdhlxybsqlgzwz.supabase.co";
var SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtqbmRidnJkaGx4eWJzcWxnend6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzNTE2OTYsImV4cCI6MjExMTkyNzY5Nn0.xbGMKUxqc6LM5g7A64niNKWFduzxdZiF4LyeRVYJfoE";
/* ------------------------------------------------------------------ */

(function () {
  'use strict';

  var SESSION_KEY = 'health-fitness-session';

  function $(id) { return document.getElementById(id); }

  function configured() {
    return SUPABASE_URL.indexOf('YOUR-PROJECT-REF') === -1 &&
      SUPABASE_ANON_KEY !== 'YOUR-ANON-KEY' &&
      SUPABASE_URL.indexOf('supabase.co') !== -1;
  }

  /* SHA-256 hash of the password, in the browser. Only the hash is ever
     sent to the database — the plain password is never stored or sent. */
  function sha256Hex(text) {
    var data = new TextEncoder().encode(text);
    return crypto.subtle.digest('SHA-256', data).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) {
        return ('0' + b.toString(16)).slice(-2);
      }).join('');
    });
  }

  function apiHeaders(extra) {
    var h = {
      'apikey': SUPABASE_ANON_KEY,
      'Authorization': 'Bearer ' + SUPABASE_ANON_KEY,
      'Content-Type': 'application/json'
    };
    if (extra) for (var k in extra) h[k] = extra[k];
    return h;
  }

  /* ---- Session (localStorage) ---- */
  function getSession() {
    try {
      var raw = localStorage.getItem(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  function isLoggedIn() { return !!getSession(); }
  function setSession(user) {
    try { localStorage.setItem(SESSION_KEY, JSON.stringify({ user_id: user.id, username: user.username })); } catch (e) { /* ignore */ }
    renderSession();
  }
  function logout() {
    try { localStorage.removeItem(SESSION_KEY); } catch (e) { /* ignore */ }
    renderSession();
    location.hash = '#login';
  }
  function renderSession() {
    var s = getSession();
    var line = $('sessionLine');
    if (line) line.hidden = !s;
    var name = $('sessionUser');
    if (name) name.textContent = s ? s.username : '';
    var navLogin = $('navLogin');
    if (navLogin) navLogin.hidden = !!s;
  }

  function setMsg(el, text, ok) {
    if (!el) return;
    el.textContent = text;
    el.className = 'msg ' + (ok ? 'ok' : 'err');
  }

  /* ---- Sign up ----
     1. Check the username is free in the users table.
     2. Insert the user (username, email, SHA-256 password hash) into users.
     3. Sign up with Supabase Auth — Supabase then sends a confirmation /
        welcome email to the user's email address (the Email integration). */
  function signUp(username, email, password) {
    if (!configured()) {
      return Promise.resolve({ ok: false, error: 'The database is not connected yet. Ask the site owner to add the Supabase project URL and anon key.' });
    }
    if (!username || username.length < 3) return Promise.resolve({ ok: false, error: 'Please choose a username of at least 3 characters.' });
    if (!email || email.indexOf('@') === -1) return Promise.resolve({ ok: false, error: 'Please enter a valid email address.' });
    if (!password || password.length < 6) return Promise.resolve({ ok: false, error: 'Please choose a password of at least 6 characters.' });
    return sha256Hex(password).then(function (hash) {
      return fetch(SUPABASE_URL + '/rest/v1/users?username=eq.' + encodeURIComponent(username) + '&select=id', { headers: apiHeaders() })
        .then(function (res) { return res.json(); })
        .then(function (rows) {
          if (rows && rows.length) throw new Error('username already taken');
          return fetch(SUPABASE_URL + '/rest/v1/users', {
            method: 'POST',
            headers: apiHeaders({ 'Prefer': 'return=representation' }),
            body: JSON.stringify({ username: username, email: email, password_hash: hash })
          }).then(function (res) {
            if (!res.ok) return res.json().then(function (body) { throw new Error((body && body.message) || 'Could not save the account.'); });
            return res.json();
          });
        })
        .then(function (rows) {
          var user = rows && rows[0];
          if (!user || !user.id) throw new Error('Could not save the account.');
          /* Email integration: Supabase Auth sends the confirmation /
             welcome email to the address the user signed up with. */
          return fetch(SUPABASE_URL + '/auth/v1/signup', {
            method: 'POST',
            headers: apiHeaders(),
            body: JSON.stringify({ email: email, password: password })
          }).then(function (res) { return res.json().then(function (body) { return { user: user, authOk: res.ok, authBody: body }; }); })
            .catch(function () { return { user: user, authOk: false, authBody: null }; });
        })
        .then(function (result) {
          setSession(result.user);
          return { ok: true, user: result.user, email: email, authOk: result.authOk };
        })
        .catch(function (err) {
          return { ok: false, error: err && err.message ? err.message : 'Sign up failed. Please try again.' };
        });
    });
  }

  /* ---- Login ----
     Fetch the user row by username, hash the entered password and
     compare it with the stored password_hash. */
  function login(username, password) {
    if (!configured()) {
      return Promise.resolve({ ok: false, error: 'The database is not connected yet. Ask the site owner to add the Supabase project URL and anon key.' });
    }
    if (!username || !password) return Promise.resolve({ ok: false, error: 'Please enter your username and password.' });
    return sha256Hex(password).then(function (hash) {
      return fetch(SUPABASE_URL + '/rest/v1/users?username=eq.' + encodeURIComponent(username) + '&select=id,username,password_hash', { headers: apiHeaders() })
        .then(function (res) { return res.json(); })
        .then(function (rows) {
          if (!rows || !rows.length) return { ok: false, error: 'No account with that username. Please sign up first.' };
          var user = rows[0];
          if (user.password_hash !== hash) return { ok: false, error: 'Wrong password. Please try again.' };
          setSession(user);
          return { ok: true, user: user };
        })
        .catch(function (err) {
          return { ok: false, error: err && err.message ? err.message : 'Login failed. Please try again.' };
        });
    });
  }

  /* ---- Sync to the database (fire-and-forget) ----
     Called when a logged-in user saves a reading or a workout.
     A network failure must never break local saving: localStorage
     remains the source of truth on the device. */
  function syncReading(rec) {
    var s = getSession();
    if (!s || !configured() || !rec) return;
    fetch(SUPABASE_URL + '/rest/v1/readings', {
      method: 'POST',
      headers: apiHeaders({ 'Prefer': 'return=minimal' }),
      body: JSON.stringify({
        user_id: s.user_id, date: rec.date, steps: rec.steps || null,
        heart_rate: rec.heart_rate || null, sleep_hours: rec.sleep_hours || null,
        calories: rec.calories || null, distance_km: rec.distance_km || null,
        weight_kg: rec.weight_kg || null
      })
    }).catch(function (err) { if (window.console) console.warn('Reading could not be saved to the database:', err); });
  }
  function syncWorkout(w) {
    var s = getSession();
    if (!s || !configured() || !w) return;
    fetch(SUPABASE_URL + '/rest/v1/workouts', {
      method: 'POST',
      headers: apiHeaders({ 'Prefer': 'return=minimal' }),
      body: JSON.stringify({ user_id: s.user_id, type: w.type, duration_min: w.duration, date: w.date })
    }).catch(function (err) { if (window.console) console.warn('Workout could not be saved to the database:', err); });
  }

  /* ---- Login page wiring ---- */
  function showTab(which) {
    var loginForm = $('loginForm');
    var signupForm = $('signupForm');
    if (loginForm) loginForm.hidden = which !== 'login';
    if (signupForm) signupForm.hidden = which !== 'signup';
    var lt = $('tabLogin'), st = $('tabSignup');
    if (lt) lt.classList.toggle('active', which === 'login');
    if (st) st.classList.toggle('active', which === 'signup');
  }

  function init() {
    renderSession();
    var tabLogin = $('tabLogin'), tabSignup = $('tabSignup');
    if (tabLogin) tabLogin.addEventListener('click', function () { showTab('login'); });
    if (tabSignup) tabSignup.addEventListener('click', function () { showTab('signup'); });

    var loginForm = $('loginForm');
    if (loginForm) loginForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var btn = $('loginSubmit');
      if (btn) btn.disabled = true;
      setMsg($('loginMsg'), 'Logging in...', true);
      login($('loginUsername').value.trim(), $('loginPassword').value).then(function (result) {
        if (btn) btn.disabled = false;
        if (result.ok) {
          setMsg($('loginMsg'), 'Welcome back, ' + result.user.username + '!', true);
          location.hash = '#dashboard';
        } else {
          setMsg($('loginMsg'), result.error, false);
        }
      });
    });

    var signupForm = $('signupForm');
    if (signupForm) signupForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var btn = $('signupSubmit');
      if (btn) btn.disabled = true;
      setMsg($('signupMsg'), 'Creating your account...', true);
      signUp($('suUsername').value.trim(), $('suEmail').value.trim(), $('suPassword').value).then(function (result) {
        if (btn) btn.disabled = false;
        if (result.ok) {
          setMsg($('signupMsg'), 'Account created for ' + result.user.username + '! ' + (result.authOk ? 'A confirmation email was sent to ' + result.email + '.' : 'The welcome email could not be sent, but your account is saved.'), true);
          location.hash = '#dashboard';
        } else {
          setMsg($('signupMsg'), result.error, false);
        }
      });
    });

    var logoutBtn = $('logoutBtn');
    if (logoutBtn) logoutBtn.addEventListener('click', logout);
  }

  window.HealthFitnessAuth = {
    isLoggedIn: isLoggedIn,
    getSession: getSession,
    logout: logout,
    syncReading: syncReading,
    syncWorkout: syncWorkout,
    configured: configured
  };

  init();
})();
