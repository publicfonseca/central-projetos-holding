/* Camada de ligação: mantém a API window.claude.use('db'|'assets'|'user') que o sistema usa,
   mas grava no Supabase e exige login por e-mail (link mágico). */
(function () {
  const SUPABASE_URL = 'https://srghyzsuosogthwyxvjn.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_l95T8yCGNbfCU3ao-8XaHg_FWgdo7Q7';
  const TABLES = ['empresas', 'setores', 'membros', 'projetos', 'etapas', 'notificacoes'];

  // Link vencido ou já usado: o Supabase devolve o motivo no endereço. Lido antes de o cliente limpar a URL.
  const linkInvalido = /[#&?]error(_code)?=/.test(location.hash + location.search);

  let tokenAtual = null;
  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  sb.auth.onAuthStateChange((_ev, session) => { tokenAtual = session ? session.access_token : null; });

  /* ---------- tela de login ---------- */
  function loginScreen() {
    return new Promise((resolve) => {
      const wrap = document.createElement('div');
      wrap.id = 'login-gate';
      wrap.style.cssText = 'position:fixed;inset:0;z-index:999;display:grid;place-items:center;background:var(--bg,#f6f7fb);font:15px Figtree,system-ui,sans-serif;padding:16px';
      wrap.innerHTML = `
        <form id="lg-form" style="background:var(--panel,#fff);color:var(--ink,#323338);border-radius:12px;padding:26px;width:min(380px,100%);box-shadow:0 8px 28px #0002">
          <div style="font-weight:700;font-size:18px;margin-bottom:6px">Projects</div>
          <div style="font-size:14px;color:#676879;margin-bottom:16px">Entre com o seu e-mail. Enviaremos um link de acesso, sem senha.</div>
          <input id="lg-mail" type="email" required placeholder="seu@email.com" style="width:100%;height:40px;border:1px solid #d0d4e4;border-radius:6px;padding:0 10px;font:inherit">
          <button id="lg-btn" style="margin-top:12px;width:100%;height:40px;border:0;border-radius:6px;background:#0073ea;color:#fff;font:inherit;font-weight:600;cursor:pointer">Receber link de acesso</button>
          <div id="lg-msg" style="margin-top:12px;font-size:14px;color:#676879"></div>
        </form>`;
      document.body.appendChild(wrap);
      const btn = document.getElementById('lg-btn');
      const msg = document.getElementById('lg-msg');
      const rotulo = btn.textContent;
      if (linkInvalido) msg.textContent = 'Este link venceu ou já foi usado. Peça um novo abaixo e abra só o e-mail mais recente.';
      // Trava o botão durante o intervalo mínimo que o servidor exige entre dois envios.
      const aguardar = (seg) => {
        const fim = Date.now() + seg * 1000;
        btn.disabled = true;
        btn.style.opacity = '.6';
        const passo = () => {
          const falta = Math.ceil((fim - Date.now()) / 1000);
          if (falta > 0) { btn.textContent = 'Reenviar em ' + falta + ' s'; setTimeout(passo, 500); return; }
          btn.disabled = false;
          btn.style.opacity = '';
          btn.textContent = rotulo;
        };
        passo();
      };
      const ENVIADO = 'Link enviado! Abra o e-mail mais recente (assunto "Your sign-in link") e clique em "Sign in". Se não encontrar, confira o spam.';
      document.getElementById('lg-form').onsubmit = async (e) => {
        e.preventDefault();
        if (btn.disabled) return;
        btn.disabled = true;
        btn.textContent = 'Enviando...';
        const { error } = await sb.auth.signInWithOtp({
          email: document.getElementById('lg-mail').value.trim(),
          options: { shouldCreateUser: false, emailRedirectTo: location.origin + location.pathname }
        });
        if (!error) { msg.textContent = ENVIADO; aguardar(60); return; }
        const espera = /after (\d+) seconds?/i.exec(error.message || '');
        if (espera) { msg.textContent = 'Um link já foi enviado há instantes. ' + ENVIADO.replace('Link enviado! ', ''); aguardar(Number(espera[1]) + 1); return; }
        btn.disabled = false;
        btn.textContent = rotulo;
        msg.textContent = /signups? not allowed/i.test(error.message || '')
          ? 'Este e-mail ainda não tem acesso. Peça ao administrador para enviar o convite.'
          : 'Não foi possível enviar: ' + error.message;
      };
      sb.auth.onAuthStateChange((_ev, session) => {
        if (session) { wrap.remove(); resolve(session); }
      });
    });
  }

  let sessionP = null;
  function ensureSession() {
    if (!sessionP) {
      sessionP = sb.auth.getSession().then(async ({ data }) => {
        if (data.session) return data.session;
        return loginScreen();
      });
    }
    return sessionP;
  }

  /* ---------- banco: API parecida com a do Claude ---------- */
  const listeners = {}; // tabela -> Set(fn)
  let channel = null;
  function ensureRealtime() {
    if (channel) return;
    channel = sb.channel('gp-realtime');
    TABLES.concat(['mensagens']).forEach((t) => {
      channel.on('postgres_changes', { event: '*', schema: 'public', table: t }, () => {
        (listeners[t] || new Set()).forEach((fn) => fn());
      });
    });
    channel.subscribe();
  }

  function listen(table, filter, cb, onErr) {
    ensureRealtime();
    const run = async () => {
      try {
        let docs;
        if (table === 'mensagens') {
          const { data, error } = await sb.from('mensagens').select('id,data').eq('projeto_id', filter);
          if (error) throw error;
          docs = data.map((r) => r.data).sort((a, b) => (a.t || 0) - (b.t || 0));
          docs = docs.map((d, i) => ({ id: d.id || String(i), data: () => d }));
        } else {
          const { data, error } = await sb.from(table).select('id,data');
          if (error) throw error;
          docs = data.map((r) => ({ id: r.id, data: () => r.data }));
        }
        cb({ docs, metadata: { fromCache: false } });
      } catch (e) {
        if (onErr) onErr(e);
      }
    };
    (listeners[table] = listeners[table] || new Set()).add(run);
    run();
    return () => listeners[table].delete(run);
  }

  function collection(path) {
    const m = path.match(/^salas\/([^/]+)\/msgs$/);
    if (m) {
      const pid = m[1];
      const q = {
        _t: 'asc',
        _lim: 500,
        orderBy(_f, dir) { q._t = dir || 'asc'; return q; },
        limit(n) { q._lim = n; return q; },
        onSnapshot(next, err) {
          return listen('mensagens', pid, (snap) => {
            let docs = snap.docs;
            if (q._t === 'desc') docs = docs.slice().reverse();
            next({ docs: docs.slice(0, q._lim), metadata: snap.metadata });
          }, err);
        },
        doc(mid) {
          return {
            async update(patch) {
              const { data: cur, error: e1 } = await sb.from('mensagens').select('data').eq('id', mid).single();
              if (e1) throw e1;
              const { error } = await sb.from('mensagens').update({ data: { ...cur.data, ...patch } }).eq('id', mid);
              if (error) throw error;
            },
            async delete() {
              const { error } = await sb.from('mensagens').delete().eq('id', mid);
              if (error) throw error;
            }
          };
        },
        async add(obj) {
          const id = crypto.randomUUID();
          const row = { id, projeto_id: pid, data: { ...obj, id } };
          const { error } = await sb.from('mensagens').insert(row);
          if (error) throw error;
          return { id };
        }
      };
      return q;
    }
    if (!TABLES.includes(path)) throw new Error('Coleção desconhecida: ' + path);
    return {
      onSnapshot(next, err) { return listen(path, null, next, err); },
      doc(id) {
        return {
          async set(obj) {
            const row = { id, data: obj, updated_at: new Date().toISOString() };
            // Aviso novo: insert simples. O upsert exige leitura da linha e bloqueia aviso para outra pessoa.
            if (path === 'notificacoes') {
              const ins = await sb.from(path).insert(row);
              if (!ins.error) return;
              if (ins.error.code !== '23505') throw ins.error;
              const upd = await sb.from(path).update(row).eq('id', id);
              if (upd.error) throw upd.error;
              return;
            }
            const { error } = await sb.from(path).upsert(row);
            if (error) throw error;
          },
          async delete() {
            const { error } = await sb.from(path).delete().eq('id', id);
            if (error) throw error;
          }
        };
      }
    };
  }

  /* ---------- arquivos: bucket privado "anexos" (abre com link temporário) ---------- */
  document.addEventListener('click', async (e) => {
    const a = e.target.closest && e.target.closest('a[href^="/_blob/"]');
    if (!a) return;
    e.preventDefault();
    // A aba é aberta já no clique para o navegador não bloquear como pop-up.
    const aba = window.open('', '_blank');
    if (aba) aba.opener = null;
    const { data, error } = await sb.storage.from('anexos').createSignedUrl(a.getAttribute('href').slice('/_blob/'.length), 300);
    if (error) { if (aba) aba.close(); alert('Não foi possível abrir o anexo: ' + error.message); return; }
    if (aba) aba.location.replace(data.signedUrl);
    else location.assign(data.signedUrl);
  }, true);
  const assets = {
    async upload(file) {
      const id = crypto.randomUUID().replace(/-/g, '');
      const { error } = await sb.storage.from('anexos').upload(id, file, { contentType: file.type || 'application/octet-stream', upsert: false });
      if (error) throw error;
      return { id, sizeBytes: file.size };
    }
  };

  /* ---------- configuração inicial da empresa (tabela configuracao + bucket marca) ---------- */
  const config = {
    async get() {
      await ensureSession();
      const { data, error } = await sb.from('configuracao').select('*').eq('id', 1).single();
      if (error) throw error;
      return data;
    },
    async save(patch) {
      await ensureSession();
      const { data, error } = await sb.from('configuracao').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', 1).select().single();
      if (error) throw error;
      return data;
    },
    async uploadLogo(file) {
      await ensureSession();
      const ext = (file.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '') || 'png';
      const path = 'logo-' + Date.now() + '.' + ext;
      const { error } = await sb.storage.from('marca').upload(path, file, { contentType: file.type || 'image/png', upsert: true });
      if (error) throw error;
      return sb.storage.from('marca').getPublicUrl(path).data.publicUrl;
    }
  };

  /* ---------- presença (quem está com o sistema aberto agora) ---------- */
  const presence = {
    ch: null,
    start(membroId, onSync) {
      if (!membroId || this.ch) return;
      const ch = sb.channel('presenca-membros', { config: { presence: { key: membroId } } });
      ch.on('presence', { event: 'sync' }, () => onSync(Object.keys(ch.presenceState())));
      ch.subscribe(async (st) => { if (st === 'SUBSCRIBED') await ch.track({ membroId, em: new Date().toISOString() }); });
      this.ch = ch;
    },
    stop() { if (this.ch) { sb.removeChannel(this.ch); this.ch = null; } }
  };

  /* ---------- atividade: entradas e saídas ---------- */
  const atividade = {
    /* aparelho do integrante para receber avisos push (inatividade) */
    async salvarPush(membroId, subscription) {
      const { error } = await sb.from('push_inscricoes').upsert({ membro_id: membroId, subscription, updated_at: new Date().toISOString() });
      if (error) throw error;
    },
    /* batimento: a cada 60 s o sistema avisa que a pessoa está ativa; sem batimento por 10 min o servidor registra a saída */
    iniciarBatimento(membroId) {
      const bater = async () => {
        try {
          await ensureSession();
          const { data } = await sb.from('sinal').select('encerrado').eq('membro_id', membroId).maybeSingle();
          if (data && data.encerrado) await this.registrar(membroId, 'entrada');
          await sb.from('sinal').upsert({ membro_id: membroId, visto_em: new Date().toISOString(), encerrado: false });
        } catch (e) {}
      };
      bater();
      clearInterval(this._timer);
      this._timer = setInterval(bater, 60000);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) bater(); });
    },
    async registrar(membroId, tipo) {
      await ensureSession();
      if (tipo === 'entrada') {
        /* se a sessão anterior ficou aberta (ex.: recarregou a página), ela é encerrada antes da nova entrada */
        const { data: ult } = await sb.from('atividade').select('tipo,dispositivo').eq('membro_id', membroId).order('quando', { ascending: false }).limit(1).maybeSingle();
        if (ult && ult.tipo === 'entrada') {
          const { data: sin } = await sb.from('sinal').select('visto_em').eq('membro_id', membroId).maybeSingle();
          await sb.from('atividade').insert({ id: crypto.randomUUID(), membro_id: membroId, tipo: 'saida', quando: sin?.visto_em || new Date().toISOString(), dispositivo: ult.dispositivo });
        }
      }
      const dispositivo = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ? 'Celular' : 'Web';
      const { error } = await sb.from('atividade').insert({ id: crypto.randomUUID(), membro_id: membroId, tipo, dispositivo });
      if (error) throw error;
    },
    async listar(f = {}) {
      await ensureSession();
      let q = sb.from('atividade').select('membro_id,tipo,quando,dispositivo').order('quando', { ascending: false }).limit(5000);
      if (f.inicio) q = q.gte('quando', f.inicio);
      if (f.fim) q = q.lte('quando', f.fim);
      const { data, error } = await q;
      if (error) throw error;
      return data;
    }
  };

  const db = { collection };
  const user = {
    async me() {
      const session = await ensureSession();
      return { id: session.user.id, email: session.user.email, canEdit: true, isOwner: false };
    },
    async convidar(email, membroId) {
      const session = await ensureSession();
      const r = await fetch(SUPABASE_URL + '/functions/v1/convidar-membro', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_KEY, 'Authorization': 'Bearer ' + session.access_token },
        body: JSON.stringify({ email, membroId, redirectTo: location.origin + location.pathname })
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.erro || 'Não foi possível enviar o convite');
      return j;
    },
    async signOut(membroId) {
      if (membroId) { try { await atividade.registrar(membroId, 'saida'); } catch (e) {} }
      presence.stop();
      await sb.auth.signOut();
    }
  };

  window.claude = {
    async use(name) {
      await ensureSession();
      if (name === 'db') return db;
      if (name === 'assets') return assets;
      if (name === 'user') return user;
      if (name === 'config') return config;
      if (name === 'presence') return presence;
      if (name === 'atividade') return atividade;
      return null;
    }
  };
})();
