"use client";
// Help desk answered by MADP's automated support (backend: /api/v1/helpdesk, app/member/helpdesk.js).
// Help Centre search, Raise a ticket (topic, what it is about, survey, message, one screenshot), My tickets, the
// conversation with "Did this solve it?", the short "which of these?" menu, and replies. The browser only talks to
// this panel's backend; the backend signs the call to MADP. Shown on the Support page while the help desk is on.
import React from "react";
import {
  Grid,
  Box,
  Chip,
  Badge,
  Alert,
  Typography,
  TextField,
  InputAdornment,
  Accordion,
  AccordionSummary,
  AccordionDetails,
  CircularProgress,
  MenuItem,
} from "@mui/material";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import SearchIcon from "@mui/icons-material/Search";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import AttachFileIcon from "@mui/icons-material/AttachFile";
import { api, Page } from "@/util";

const BASE = "/api/v1/helpdesk";
const MAX_CHARS = 1000;
const MAX_IMAGE = 2 * 1024 * 1024;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const TOPIC_KEYS = { Points: "points", Rewards: "rewards", Surveys: "surveys", Profile: "profile", Account: "account" };

const ok = (r) => r && r.status === "success";
const when = (d) => (d ? new Date(d).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "");
const statusColor = (t) => (t.solved ? "success" : t.status_label === "Waiting for you" ? "warning" : "info");

function readImage(file) {
  return new Promise((resolve, reject) => {
    if (!IMAGE_TYPES.includes(file.type)) return reject(new Error("Please choose a JPG, PNG or WebP image."));
    if (file.size > MAX_IMAGE) return reject(new Error("The screenshot must be 2 MB or less."));
    const r = new FileReader();
    r.onload = () => resolve({ name: file.name, type: file.type, data: String(r.result).split(",")[1] || "" });
    r.onerror = () => reject(new Error("The image could not be read."));
    r.readAsDataURL(file);
  });
}

function Title({ children }) {
  return (
    <Page.Text
      sx={{
        fontSize: "16px",
        display: "inline-block",
        fontWeight: "600",
        borderBottom: (theme) => `2px solid ${theme.palette.primary.main}`,
        pb: 0.5,
        my: 1,
      }}
    >
      {children}
    </Page.Text>
  );
}

export default function Helpdesk() {
  const [view, setView] = React.useState({ name: "home" });
  return (
    <Grid size={12} px={{ xs: 2, md: 3 }} py={2} sx={{ border: `1px solid #e0e0e0` }}>
      {view.name === "home" && <Home onNew={() => setView({ name: "new" })} onOpen={(no) => setView({ name: "ticket", no })} />}
      {view.name === "new" && <NewTicket onBack={() => setView({ name: "home" })} onDone={(no) => setView({ name: "ticket", no, fresh: true })} />}
      {view.name === "ticket" && <Ticket no={view.no} fresh={view.fresh} onBack={() => setView({ name: "home" })} />}
    </Grid>
  );
}

// ---- Help Centre and My tickets -------------------------------------------------------------------------------

function Home({ onNew, onOpen }) {
  const [tickets, setTickets] = React.useState(null);
  React.useEffect(() => {
    api.get(`${BASE}/tickets`).then((r) => setTickets(ok(r) ? r.data.tickets || [] : []));
  }, []);
  return (
    <Grid container size={12} spacing={2}>
      <Grid size={12} container justifyContent="space-between" alignItems="center">
        <Title>How can we help?</Title>
        <Page.MuiButton variant="contained" color="secondary" onClick={onNew} sx={{ fontWeight: "bold" }}>
          Raise a ticket
        </Page.MuiButton>
      </Grid>
      <Grid size={12}>
        <FaqSearch />
      </Grid>
      <Grid size={12}>
        <Title>My tickets</Title>
        {tickets === null ? (
          <Box py={4} textAlign="center"><CircularProgress size={28} /></Box>
        ) : tickets.length === 0 ? (
          <Box py={4} textAlign="center" sx={{ border: (t) => `1px solid ${t.palette.primary.main}`, borderRadius: 2 }}>
            You have no tickets yet.
          </Box>
        ) : (
          <Grid container direction="column" spacing={1}>
            {tickets.map((t) => (
              <Box
                key={t.ticket_no}
                onClick={() => onOpen(t.ticket_no)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === "Enter" && onOpen(t.ticket_no)}
                sx={{ p: 1.5, border: "1px solid #e0e0e0", borderRadius: 2, cursor: "pointer", bgcolor: "white", "&:hover": { boxShadow: 2 } }}
              >
                <Grid container justifyContent="space-between" alignItems="center" spacing={1}>
                  <Box sx={{ minWidth: 0, flex: 1 }}>
                    <Typography fontWeight={600} noWrap>
                      <Badge color="secondary" badgeContent={t.unread || 0} sx={{ pr: t.unread ? 1.5 : 0 }}>{t.subject}</Badge>
                    </Typography>
                    <Typography variant="body2" color="text.secondary" noWrap>{t.preview}</Typography>
                    <Typography variant="caption" color="text.secondary">{t.ticket_no} · {when(t.updated_at)}</Typography>
                  </Box>
                  <Chip size="small" label={t.status_label} color={statusColor(t)} />
                </Grid>
              </Box>
            ))}
          </Grid>
        )}
      </Grid>
    </Grid>
  );
}

function FaqSearch({ topic, initial = "" }) {
  const [q, setQ] = React.useState(initial);
  const [items, setItems] = React.useState([]);
  const [voted, setVoted] = React.useState({});
  React.useEffect(() => {
    const t = setTimeout(() => {
      const p = new URLSearchParams({ q, ...(topic ? { topic } : {}) });
      api.get(`${BASE}/faq?${p}`).then((r) => setItems(ok(r) ? r.data.articles || [] : []));
    }, 300);
    return () => clearTimeout(t);
  }, [q, topic]);
  const vote = (id, helpful) => {
    setVoted((v) => ({ ...v, [id]: true }));
    api.post(`${BASE}/faq/${id}/feedback`, { helpful });
  };
  return (
    <Box>
      <TextField
        fullWidth
        size="small"
        placeholder="Search the help centre, e.g. points not credited"
        value={q}
        onChange={(e) => setQ(e.target.value.slice(0, 200))}
        slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon /></InputAdornment> } }}
        sx={{ bgcolor: "white", mb: 1 }}
      />
      {items.map((a) => (
        <Accordion key={a.id} disableGutters onChange={(e, open) => open && api.post(`${BASE}/faq/${a.id}/view`, {})} sx={{ boxShadow: 0, border: "1px solid #e0e0e0", borderRadius: 2, mb: 1, "&:before": { display: "none" } }}>
          <AccordionSummary expandIcon={<ExpandMoreIcon />}>
            <Typography fontWeight={500}>{a.title}</Typography>
          </AccordionSummary>
          <AccordionDetails>
            <Typography variant="body2" sx={{ whiteSpace: "pre-line" }}>{a.body}</Typography>
            <Box mt={1} display="flex" alignItems="center" gap={1}>
              {voted[a.id] ? (
                <Typography variant="caption" color="text.secondary">Thanks for telling us.</Typography>
              ) : (
                <>
                  <Typography variant="caption">Did this help?</Typography>
                  <Page.MuiButton size="small" variant="outlined" color="secondary" onClick={() => vote(a.id, true)}>Yes</Page.MuiButton>
                  <Page.MuiButton size="small" variant="outlined" color="secondary" onClick={() => vote(a.id, false)}>No</Page.MuiButton>
                </>
              )}
            </Box>
          </AccordionDetails>
        </Accordion>
      ))}
    </Box>
  );
}

// ---- Raise a ticket ---------------------------------------------------------------------------------------------

function NewTicket({ onBack, onDone }) {
  const [meta, setMeta] = React.useState(null);
  const [pick, setPick] = React.useState({ surveys: [], redemptions: [] });
  const [category, setCategory] = React.useState("");
  const [sub, setSub] = React.useState("");
  const [surveyRef, setSurveyRef] = React.useState("");
  const [message, setMessage] = React.useState("");
  const [image, setImage] = React.useState(null);
  const [website, setWebsite] = React.useState("");
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const idem = React.useRef(typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `t-${Date.now()}-${Math.random().toString(36).slice(2)}`);

  React.useEffect(() => {
    api.get(`${BASE}/topics`).then((r) => (ok(r) ? setMeta(r.data) : setError(r?.message || "The help desk is not available right now.")));
    api.get(`${BASE}/pickers`).then((r) => ok(r) && setPick(r.data));
  }, []);

  const topic = meta?.topics?.find((t) => t.category === category);
  const wantsSurvey = meta?.pickers?.survey?.includes(category);
  const canSend = category && sub && (message.trim() || sub !== "Other") && !busy;

  const submit = async () => {
    setBusy(true);
    setError("");
    const r = await api.post(
      `${BASE}/tickets`,
      { category, sub_category: sub, survey_ref: wantsSurvey ? surveyRef || null : null, message: message.trim() || null, attachment: image, website },
      { headers: { "Idempotency-Key": idem.current } },
    );
    setBusy(false);
    if (ok(r)) onDone(r.data.ticket_no);
    else setError(r?.message || "The ticket could not be sent. Please try again.");
  };

  return (
    <Grid container size={12} spacing={2}>
      <Grid size={12} display="flex" alignItems="center" gap={1}>
        <Page.MuiButton size="small" color="secondary" startIcon={<ArrowBackIcon />} onClick={onBack}>Back</Page.MuiButton>
        <Title>Raise a ticket</Title>
      </Grid>
      {error && <Grid size={12}><Alert severity="error">{error}</Alert></Grid>}
      {!meta ? (
        !error && <Grid size={12} textAlign="center" py={4}><CircularProgress size={28} /></Grid>
      ) : (
        <>
          <Grid size={12}>
            <Typography fontWeight={600} mb={1}>What is it about?</Typography>
            <Grid container spacing={1}>
              {meta.topics.map((t) => (
                <Grid key={t.category} size={{ xs: 6, sm: 4, md: 2 }}>
                  <Box
                    role="button"
                    tabIndex={0}
                    onClick={() => { setCategory(t.category); setSub(""); }}
                    onKeyDown={(e) => e.key === "Enter" && (setCategory(t.category), setSub(""))}
                    sx={{
                      p: 1.5, textAlign: "center", borderRadius: 2, cursor: "pointer", fontWeight: 600, height: "100%",
                      border: (th) => `2px solid ${category === t.category ? th.palette.secondary.main : "#e0e0e0"}`,
                      bgcolor: category === t.category ? "rgba(0,0,0,0.03)" : "white",
                    }}
                  >
                    {t.category}
                  </Box>
                </Grid>
              ))}
            </Grid>
          </Grid>
          {topic && (
            <Grid size={12}>
              <Typography fontWeight={600} mb={1}>Which of these fits best?</Typography>
              <Box display="flex" flexWrap="wrap" gap={1}>
                {topic.sub_categories.map((s) => (
                  <Chip key={s.sub_category} label={s.label} clickable color={sub === s.sub_category ? "secondary" : "default"} variant={sub === s.sub_category ? "filled" : "outlined"} onClick={() => setSub(s.sub_category)} />
                ))}
              </Box>
            </Grid>
          )}
          {topic && TOPIC_KEYS[category] && (
            <Grid size={12}>
              <Typography variant="body2" color="text.secondary" mb={1}>These answers may already help:</Typography>
              <FaqSearch topic={TOPIC_KEYS[category]} />
            </Grid>
          )}
          {sub && wantsSurvey && (
            <Grid size={{ xs: 12, md: 6 }}>
              <TextField select fullWidth size="small" label="Which survey? (optional)" value={surveyRef} onChange={(e) => setSurveyRef(e.target.value)} sx={{ bgcolor: "white" }}>
                <MenuItem value="">Not about one survey</MenuItem>
                {pick.surveys.map((s) => (
                  <MenuItem key={s.ref} value={s.ref}>{s.label}{s.at ? ` · ${new Date(s.at).toLocaleDateString()}` : ""}</MenuItem>
                ))}
              </TextField>
            </Grid>
          )}
          {sub && (
            <>
              <Grid size={12}>
                <TextField
                  fullWidth
                  multiline
                  minRows={4}
                  label="Tell us what happened"
                  value={message}
                  onChange={(e) => setMessage(e.target.value.slice(0, MAX_CHARS))}
                  helperText={`${message.length}/${MAX_CHARS}`}
                  sx={{ bgcolor: "white" }}
                />
                {/* left empty by people; filled in only by bots */}
                <input type="text" name="website" value={website} onChange={(e) => setWebsite(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: "absolute", left: "-10000px", width: 1, height: 1, opacity: 0 }} />
              </Grid>
              <Grid size={12} display="flex" alignItems="center" gap={1} flexWrap="wrap">
                <Page.MuiButton component="label" size="small" variant="outlined" color="secondary" startIcon={<AttachFileIcon />}>
                  {image ? "Change screenshot" : "Add a screenshot"}
                  <input hidden type="file" accept={IMAGE_TYPES.join(",")} onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (!f) return;
                    try { setImage(await readImage(f)); setError(""); } catch (err) { setError(err.message); }
                  }} />
                </Page.MuiButton>
                {image && <Chip size="small" label={image.name} onDelete={() => setImage(null)} />}
                <Typography variant="caption" color="text.secondary">JPG, PNG or WebP, up to 2 MB</Typography>
              </Grid>
              <Grid size={12} display="flex" justifyContent="flex-end" gap={1}>
                <Page.MuiButton variant="outlined" color="secondary" onClick={onBack} sx={{ fontWeight: "bold" }}>Cancel</Page.MuiButton>
                <Page.MuiButton variant="contained" color="secondary" disabled={!canSend} onClick={submit} sx={{ fontWeight: "bold" }}>
                  {busy ? "Sending…" : "Send"}
                </Page.MuiButton>
              </Grid>
            </>
          )}
        </>
      )}
    </Grid>
  );
}

// ---- One ticket -------------------------------------------------------------------------------------------------

function Screenshot({ no, id }) {
  const [src, setSrc] = React.useState(null);
  React.useEffect(() => {
    let url;
    const token = typeof window !== "undefined" ? localStorage.getItem("token") : null;
    fetch(`${BASE}/tickets/${encodeURIComponent(no)}/attachments/${id}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => { if (b) { url = URL.createObjectURL(b); setSrc(url); } })
      .catch(() => {});
    return () => url && URL.revokeObjectURL(url);
  }, [no, id]);
  return src ? <Box component="img" src={src} alt="Screenshot" sx={{ maxWidth: "100%", maxHeight: 240, borderRadius: 1, mt: 1, display: "block" }} /> : null;
}

function Ticket({ no, fresh, onBack }) {
  const [t, setT] = React.useState(null);
  const [error, setError] = React.useState("");
  const [reply, setReply] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [about, setAbout] = React.useState("");

  const load = React.useCallback(() => {
    api.get(`${BASE}/tickets/${encodeURIComponent(no)}`).then((r) => (ok(r) ? setT(r.data) : setError(r?.message || "This ticket could not be opened.")));
  }, [no]);
  React.useEffect(() => {
    load();
    // A new ticket is usually answered within seconds: look again a few times.
    if (!fresh) return;
    const timers = [4000, 10000, 25000].map((ms) => setTimeout(load, ms));
    return () => timers.forEach(clearTimeout);
  }, [load, fresh]);

  const post = async (path, body) => {
    setBusy(true);
    setError("");
    const r = await api.post(`${BASE}/tickets/${encodeURIComponent(no)}/${path}`, body);
    setBusy(false);
    if (!ok(r)) setError(r?.message || "That did not work. Please try again.");
    else load();
    return ok(r);
  };

  if (!t)
    return (
      <Box>
        <Page.MuiButton size="small" color="secondary" startIcon={<ArrowBackIcon />} onClick={onBack}>Back</Page.MuiButton>
        {error ? <Alert severity="error" sx={{ mt: 1 }}>{error}</Alert> : <Box py={4} textAlign="center"><CircularProgress size={28} /></Box>}
      </Box>
    );

  const c = t.clarify_options;
  const canReply = !t.solved || t.can_reopen;
  return (
    <Grid container size={12} spacing={2}>
      <Grid size={12} display="flex" alignItems="center" justifyContent="space-between" gap={1} flexWrap="wrap">
        <Box display="flex" alignItems="center" gap={1}>
          <Page.MuiButton size="small" color="secondary" startIcon={<ArrowBackIcon />} onClick={onBack}>Back</Page.MuiButton>
          <Title>Ticket {t.ticket_no}</Title>
        </Box>
        <Chip label={t.status_label} color={statusColor(t)} />
      </Grid>
      {fresh && t.messages.length <= 1 && (
        <Grid size={12}><Alert severity="success">Thanks, we have your ticket {t.ticket_no}. Most answers arrive here within a minute.</Alert></Grid>
      )}
      <Grid size={12} container direction="column" spacing={1}>
        {t.messages.map((m) => (
          <Box key={m.id} sx={{ alignSelf: m.from === "member" ? "flex-end" : "flex-start", maxWidth: { xs: "92%", md: "75%" }, p: 1.5, borderRadius: 2, bgcolor: m.from === "member" ? "rgba(0,0,0,0.04)" : "white", border: "1px solid #e0e0e0" }}>
            <Typography variant="caption" color="text.secondary">{m.from === "member" ? "You" : m.author} · {when(m.created_at)}</Typography>
            <Typography variant="body2" sx={{ whiteSpace: "pre-line", overflowWrap: "anywhere" }}>{m.body}</Typography>
            {m.attachment && <Screenshot no={t.ticket_no} id={m.attachment.id} />}
          </Box>
        ))}
      </Grid>
      {error && <Grid size={12}><Alert severity="error">{error}</Alert></Grid>}
      {c?.kind === "intents" && (
        <Grid size={12}>
          <Typography fontWeight={600} mb={1}>Which of these is closest?</Typography>
          <Box display="flex" flexWrap="wrap" gap={1}>
            {c.options.map((o) => (
              <Chip key={o.code} label={o.label} clickable color="secondary" variant="outlined" disabled={busy} onClick={() => post("clarify", { intent_code: o.code })} />
            ))}
            <Chip label="Something else" clickable variant="outlined" disabled={busy} onClick={() => post("clarify", { intent_code: "OTHER" })} />
          </Box>
        </Grid>
      )}
      {c?.kind === "followup" && (
        <Grid size={12}>
          <Typography fontWeight={600} mb={1}>What is it about?</Typography>
          <Box display="flex" flexWrap="wrap" gap={1} mb={1}>
            {c.about.map((o) => (
              <Chip key={o.code} label={o.label} clickable color={about === o.code ? "secondary" : "default"} variant={about === o.code ? "filled" : "outlined"} onClick={() => setAbout(o.code)} />
            ))}
          </Box>
          {about && (
            <>
              <Typography fontWeight={600} mb={1}>Did it happen in the last 7 days?</Typography>
              <Box display="flex" flexWrap="wrap" gap={1}>
                {c.recent.map((o) => (
                  <Chip key={o.code} label={o.label} clickable color="secondary" variant="outlined" disabled={busy} onClick={() => post("clarify", { intent_code: "OTHER", about, recent: o.code === "yes" || o.code === "true" })} />
                ))}
              </Box>
            </>
          )}
        </Grid>
      )}
      {t.show_feedback && (
        <Grid size={12}>
          <Box sx={{ p: 1.5, border: "1px dashed #bdbdbd", borderRadius: 2, display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
            <Typography fontWeight={600}>Did this solve your problem?</Typography>
            <Page.MuiButton size="small" variant="contained" color="secondary" disabled={busy} onClick={() => post("feedback", { solved: true })}>Yes</Page.MuiButton>
            <Page.MuiButton size="small" variant="outlined" color="secondary" disabled={busy} onClick={() => post("feedback", { solved: false })}>No</Page.MuiButton>
          </Box>
        </Grid>
      )}
      {canReply ? (
        <Grid size={12}>
          <TextField
            fullWidth
            multiline
            minRows={3}
            label={t.solved ? "Still need help? Reply to reopen this ticket" : "Reply"}
            value={reply}
            onChange={(e) => setReply(e.target.value.slice(0, MAX_CHARS))}
            helperText={`${reply.length}/${MAX_CHARS}`}
            sx={{ bgcolor: "white" }}
          />
          <Box display="flex" justifyContent="flex-end" mt={1}>
            <Page.MuiButton variant="contained" color="secondary" disabled={!reply.trim() || busy} onClick={async () => (await post("messages", { message: reply.trim() })) && setReply("")} sx={{ fontWeight: "bold" }}>
              Send reply
            </Page.MuiButton>
          </Box>
        </Grid>
      ) : (
        <Grid size={12}><Alert severity="info">This ticket is closed. If you still need help, please raise a new ticket.</Alert></Grid>
      )}
    </Grid>
  );
}
