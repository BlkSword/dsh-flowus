/**
 * Browser half of `@blksword/dsh-flowus`: the Settings → FlowUs page.
 *
 * The host serves built client bundles, so this file is authored directly in
 * the shim format the shell's module loader consumes — one
 * `window.__ModuleLoader__.load({ id, factory })` registration whose factory
 * receives the shell's `require`. There is no build step and no bundler:
 * `react`, `react/jsx-runtime` and `@deepseek-ai/dsh-client-ui-primitives`
 * come from the shell's frozen platform module table, everything else this
 * page needs is the host's own JSON API over `fetch`.
 *
 * The page is contributed into the `settings.section` slot, which the settings
 * shell renders as one page in the settings navigation. All copy comes from
 * this plugin's dictionary (`settings.flowus`); all state comes from
 * `GET /flowus/api/status`, and every button posts to a sibling route that
 * answers with the same snapshot, so one render path covers every action.
 */

window.__ModuleLoader__.load({
  id: '@blksword/dsh-flowus',
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });

    const react = require('react');
    const jsxRuntime = require('react/jsx-runtime');
    const primitives = require('@deepseek-ai/dsh-client-ui-primitives');
    const ReactDOM = require('react-dom');
    const jsx = jsxRuntime.jsx;
    const jsxs = jsxRuntime.jsxs;
    const Fragment = jsxRuntime.Fragment;
    const Button = primitives.Button;
    const Input = primitives.Input;
    const Tag = primitives.Tag;
    const StateDot = primitives.StateDot;

    /** Dictionary namespace owned by this plugin's settings page. */
    const NS = 'settings.flowus';

    /** Route prefix the host plugin serves behind the connection trust fence. */
    const API_PREFIX = '/flowus/api';

    /** How often the page re-reads status while a browser login is running. */
    const LOGIN_POLL_MS = 1500;

    const en = {
      nav: 'FlowUs',
      title: 'FlowUs',
      description: 'Official FlowUs MCP server: authorize once in your browser, then let the agent read and write your workspace.',
      loading: 'Reading FlowUs state…',
      unauthorized: 'Not authorized',
      unauthorizedDetail: 'Click “Sign in with FlowUs”, then approve the request in the browser tab that opens.',
      authorized: 'Authorized',
      authorizedDetail: 'The browser authorization is stored and refreshable.',
      authorizedNotConnected: 'Authorized, not connected',
      authorizedNotConnectedDetail: 'The stored authorization is fine, but no MCP session is open. Use Reconnect; if that keeps failing, sign in again.',
      loginPendingShort: 'Waiting for the browser…',
      loginPending: 'A browser tab was opened for the FlowUs authorization. Approve the request there; this page updates by itself.',
      loginWaiting: 'Waiting {time}',
      loginFailed: 'Authorization failed',
      connected: 'Connected',
      connectedDetail: 'Tools are published to the model.',
      signIn: 'Sign in with FlowUs',
      signInAgain: 'Re-authorize',
      cancelLogin: 'Cancel',
      reload: 'Reconnect',
      reloadHint: 'Open a fresh MCP session and re-sync the tool list.',
      logout: 'Sign out',
      logoutHint: 'Delete the stored FlowUs credentials. The FlowUs tools go offline until you sign in again.',
      refresh: 'Refresh',
      server: 'MCP endpoint',
      namespace: 'Tool namespace',
      callback: 'Callback URL',
      portFallback: 'fallback port',
      skill: 'FlowUs skill',
      stateFile: 'Credential file',
      scope: 'Scope',
      expires: 'Expires',
      expiresNever: 'no expiry reported',
      refreshToken: 'Refresh token',
      writePolicy: 'Write policy',
      policyReadOnly: 'Read-only (write tools hidden)',
      policyDangerous: 'Confirm dangerous writes',
      policyAll: 'Confirm every write',
      policyOff: 'No confirmation',
      skills: 'FlowUs skills',
      skillsCount: '{count} registered',
      version: 'Server version',
      yes: 'yes',
      no: 'no',
      tools: 'Tools',
      toolsCount: '{count} tool(s) published',
      toolsFiltered: '{shown} of {total} shown',
      toolsSearch: 'Search tools by name or description',
      toolsNoMatch: 'No tool matches “{query}”.',
      noTools: 'No tools are published yet. Authorize, then use Reconnect.',
      readOnly: 'read-only',
      write: 'write',
      copy: 'Copy',
      copied: 'Copied',
      copyStatePath: 'Copy the credential file path',
      copyLoginUrl: 'Copy the authorization URL',
      lastSync: 'Last sync',
      lastError: 'Last error',
      retryingAutomatically: 'the server is temporarily unavailable, so the plugin retries automatically',
      busy: 'Working…',
      retry: 'Retry',
      unknownError: 'Unknown error',
      timeNow: 'just now',
      timeMinutes: '{count} min ago',
      timeHours: '{count} h ago',
      timeDays: '{count} d ago',
      toolTitle: 'FlowUs · {action}',
      toolRunning: 'Running',
      toolPreparing: 'Preparing…',
      toolFailed: 'Failed',
      toolStopped: 'Stopped',
      toolResults: '{count} result(s)',
      toolMore: 'more on the server',
      toolOpen: 'Open in FlowUs',
      toolError: 'Error',
      toolDirectory: '{count} entries',
      scopeChip: 'FlowUs pages',
      scopeChipCount: 'FlowUs pages · {count}',
      scopeChipNone: 'FlowUs pages · none',
      scopeTitle: 'FlowUs pages visible in this conversation',
      scopeDescription: 'Choose which FlowUs pages the agent may see in this conversation. With none selected, no pages are visible.',
      scopeSearch: 'Search pages',
      scopeLoading: 'Loading FlowUs pages…',
      scopeEmpty: 'No FlowUs pages found.',
      scopeNotConnected: 'Connect FlowUs first to choose pages.',
      scopeClear: 'Clear',
      scopeDone: 'Done',
      scopeSelected: '{count} selected',
      scopeNoneSelected: 'None selected',
      scopeSelectAll: 'Select all',
      scopeAllSelected: 'All selected',
      scopeOnlySelected: 'Only selected pages are visible to the agent.',
      scopeSaving: 'Saving…',
      scopeError: 'Could not update the FlowUs page scope.',
    };

    const zh = {
      nav: 'FlowUs',
      title: 'FlowUs',
      description: '连接 FlowUs 官方 MCP 服务器：在浏览器里授权一次，之后就可以让 Agent 直接读写你的空间。',
      loading: '正在读取 FlowUs 状态…',
      unauthorized: '未授权',
      unauthorizedDetail: '点击「登录 FlowUs」，在打开的浏览器页面里确认授权即可。',
      authorized: '已授权',
      authorizedDetail: '浏览器授权凭据已保存，可自动续期。',
      authorizedNotConnected: '已授权，但未连接',
      authorizedNotConnectedDetail: '凭据本身没问题，只是当前没有处于连接的 MCP 会话。可点「重新连接」；若持续失败，请重新授权。',
      loginPendingShort: '等待浏览器授权…',
      loginPending: '已打开 FlowUs 授权页面，请在浏览器中确认；本页面会自动刷新。',
      loginWaiting: '已等待 {time}',
      loginFailed: '授权失败',
      connected: '已连接',
      connectedDetail: '工具已注册给模型使用。',
      signIn: '登录 FlowUs',
      signInAgain: '重新授权',
      cancelLogin: '取消',
      reload: '重新连接',
      reloadHint: '重新建立 MCP 会话并同步工具列表。',
      logout: '退出登录',
      logoutHint: '删除已保存的 FlowUs 凭据；在重新登录前，FlowUs 工具会下线。',
      refresh: '刷新',
      server: 'MCP 地址',
      namespace: '工具命名空间',
      callback: '回调地址',
      portFallback: '端口已回退',
      skill: 'FlowUs Skill',
      stateFile: '凭据文件',
      scope: '授权范围',
      expires: '过期时间',
      expiresNever: '未提供过期时间',
      refreshToken: 'Refresh token',
      writePolicy: '写入策略',
      policyReadOnly: '只读（写工具不上线）',
      policyDangerous: '写前确认（危险写入）',
      policyAll: '写前确认（全部写工具）',
      policyOff: '不确认',
      skills: 'FlowUs Skills',
      skillsCount: '已注册 {count} 个',
      version: '服务端版本',
      yes: '有',
      no: '无',
      tools: '工具',
      toolsCount: '已注册 {count} 个工具',
      toolsFiltered: '共 {total} 个，显示 {shown} 个',
      toolsSearch: '按名称或描述搜索工具',
      toolsNoMatch: '没有工具匹配「{query}」。',
      noTools: '还没有注册任何工具。完成授权后点「重新连接」。',
      readOnly: '只读',
      write: '写入',
      copy: '复制',
      copied: '已复制',
      copyStatePath: '复制凭据文件路径',
      copyLoginUrl: '复制授权地址',
      lastSync: '上次同步',
      lastError: '最近错误',
      retryingAutomatically: '服务器暂时不可用，插件会自动重试',
      busy: '处理中…',
      retry: '重试',
      unknownError: '未知错误',
      timeNow: '刚刚',
      timeMinutes: '{count} 分钟前',
      timeHours: '{count} 小时前',
      timeDays: '{count} 天前',
      toolTitle: 'FlowUs · {action}',
      toolRunning: '执行中',
      toolPreparing: '准备中…',
      toolFailed: '失败',
      toolStopped: '已中止',
      toolResults: '{count} 条结果',
      toolMore: '服务器还有更多',
      toolOpen: '在 FlowUs 中打开',
      toolError: '错误',
      toolDirectory: '{count} 个条目',
      scopeChip: 'FlowUs 页面',
      scopeChipCount: 'FlowUs 页面 · {count}',
      scopeChipNone: 'FlowUs 页面 · 都不选',
      scopeTitle: '本次对话可见的 FlowUs 页面',
      scopeDescription: '选择本次对话中 Agent 可以查看的 FlowUs 页面；不选则任何页面都不可见。',
      scopeSearch: '搜索页面',
      scopeLoading: '正在读取 FlowUs 页面…',
      scopeEmpty: '没有找到 FlowUs 页面。',
      scopeNotConnected: '请先连接 FlowUs 再选择页面。',
      scopeClear: '清除范围',
      scopeDone: '完成',
      scopeSelected: '已选 {count} 页',
      scopeNoneSelected: '都不选',
      scopeSelectAll: '全选',
      scopeAllSelected: '已全选',
      scopeOnlySelected: '仅所选页面对 Agent 可见。',
      scopeSaving: '保存中…',
      scopeError: '无法更新 FlowUs 页面范围。',
    };

    /**
     * Read one host route and unwrap the snapshot envelope.
     * @param {string} path - route suffix below {@link API_PREFIX}.
     * @param {'GET' | 'POST'} method - HTTP method the route accepts.
     * @returns {Promise<object>} the status snapshot.
     */
    async function requestJson(path, method, body) {
      const headers = { accept: 'application/json' };
      if (body !== undefined) headers['content-type'] = 'application/json';
      const response = await fetch(`${API_PREFIX}${path}`, {
        method,
        headers,
        credentials: 'same-origin',
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      if (!response.ok) throw new Error(`${method} ${API_PREFIX}${path} failed with HTTP ${response.status}`);
      const payload = await response.json();
      if (!payload || payload.ok !== true) {
        throw new Error((payload && payload.error) || 'the FlowUs host route reported an unknown failure');
      }
      return payload.snapshot;
    }

    const api = {
      status: () => requestJson('/status', 'GET'),
      login: () => requestJson('/login', 'POST'),
      cancelLogin: () => requestJson('/login-cancel', 'POST'),
      logout: () => requestJson('/logout', 'POST'),
      reload: () => requestJson('/reload', 'POST'),
      scope: (sessionId, includeAvailable = false) => requestJson(`/scope?sessionId=${encodeURIComponent(sessionId)}${includeAvailable ? '&available=1' : ''}`, 'GET'),
      setScope: (sessionId, pages) => requestJson('/scope/set', 'POST', { sessionId, pages }),
      clearScope: (sessionId) => requestJson('/scope/clear', 'POST', { sessionId }),
    };

    /**
     * Filter the tool list with a whitespace-separated, AND-ed term query.
     * @param {object[]} tools
     * @param {string} query
     * @returns {object[]} the matching subset, or the input when the query is empty.
     */
    function filterTools(tools, query) {
      const terms = String(query ?? '')
        .toLowerCase()
        .split(/\s+/u)
        .filter((term) => term.length > 0);
      if (terms.length === 0) return tools;
      return tools.filter((tool) => {
        const haystack = `${tool && tool.name ? tool.name : ''} ${tool && tool.rawName ? tool.rawName : ''} ${tool && tool.description ? tool.description : ''}`.toLowerCase();
        return terms.every((term) => haystack.includes(term));
      });
    }

    /**
     * Coarse "how long ago" bucket for a duration in milliseconds.
     * @param {number} ms
     * @returns {{ unit: 'now' | 'minutes' | 'hours' | 'days', count: number }}
     */
    function timeAgo(ms) {
      if (!Number.isFinite(ms) || ms < 45_000) return { unit: 'now', count: 0 };
      const minutes = Math.round(ms / 60_000);
      if (minutes < 60) return { unit: 'minutes', count: Math.max(1, minutes) };
      const hours = Math.round(minutes / 60);
      if (hours < 24) return { unit: 'hours', count: hours };
      return { unit: 'days', count: Math.round(hours / 24) };
    }

    /**
     * Render one duration through the dictionary.
     * @param {(key: string, values?: Record<string, string | number>) => string} t
     * @param {number} ms
     * @returns {string}
     */
    function describeAgo(t, ms) {
      const { unit, count } = timeAgo(ms);
      if (unit === 'now') return t('timeNow');
      if (unit === 'minutes') return t('timeMinutes', { count });
      if (unit === 'hours') return t('timeHours', { count });
      return t('timeDays', { count });
    }

    /**
     * Whether a snapshot's failure kind is one the host retries on its own.
     * @param {unknown} kind
     * @returns {boolean}
     */
    function isTransientErrorKind(kind) {
      return kind === 'gateway' || kind === 'transient';
    }

    /**
     * Project one snapshot into everything the page renders.
     *
     * Pure and string-complete: the React component only places what this
     * returns, so the page's whole presentation is testable without a DOM.
     * @param {object | undefined} snapshot - the host status snapshot.
     * @param {(key: string, values?: Record<string, string | number>) => string} t - dictionary reader.
     * @param {string} [query] - current tool filter.
     * @param {number} [now] - clock, injectable for tests.
     * @returns {object} the view model.
     */
    function statusViewModel(snapshot, t, query = '', now = Date.now()) {
      const auth = (snapshot && snapshot.authorization) || {};
      const connection = (snapshot && snapshot.connection) || {};
      const login = (snapshot && snapshot.login) || { phase: 'idle' };
      const tools = Array.isArray(snapshot && snapshot.tools) ? snapshot.tools : [];
      const search = typeof query === 'string' ? query : '';
      const shown = filterTools(tools, search);

      let badge;
      if (login.phase === 'pending') {
        badge = { dot: 'ongoing', tone: 'info', title: t('loginPendingShort'), detail: t('loginPending') };
      } else if (login.phase === 'failed') {
        badge = { dot: 'error', tone: 'danger', title: t('loginFailed'), detail: login.error || t('unknownError') };
      } else if (!auth.configured) {
        badge = { dot: 'warning', tone: 'warning', title: t('unauthorized'), detail: t('unauthorizedDetail') };
      } else if (!connection.connected) {
        badge = {
          dot: 'warning',
          tone: 'warning',
          title: t('authorizedNotConnected'),
          detail: t('authorizedNotConnectedDetail'),
        };
      } else {
        badge = {
          dot: 'done',
          tone: 'success',
          title: t('connected'),
          detail: t('connectedDetail'),
          tag: t('toolsCount', { count: connection.toolCount || 0 }),
        };
      }

      const statePath = snapshot && snapshot.server && snapshot.server.statePath ? snapshot.server.statePath : null;
      const facts = [
        { key: 'server', label: t('server'), value: (snapshot && snapshot.server && snapshot.server.url) || '—' },
        {
          key: 'namespace',
          label: t('namespace'),
          value: snapshot && snapshot.server && snapshot.server.namespace ? `${snapshot.server.namespace}*` : '—',
        },
        { key: 'stateFile', label: t('stateFile'), value: statePath || '—', copy: statePath },
        { key: 'scope', label: t('scope'), value: auth.scope || '—' },
        { key: 'expires', label: t('expires'), value: auth.expiresAt || t('expiresNever') },
        { key: 'refreshToken', label: t('refreshToken'), value: auth.hasRefreshToken ? t('yes') : t('no') },
      ];
      // Write guardrail state: read-only hides write tools; writeApproval names
      // the approval mode the host enforces. Omitted by pre-policy snapshots.
      const policy = snapshot && snapshot.policy ? snapshot.policy : null;
      if (policy) {
        const policyValue =
          policy.readOnly === true
            ? t('policyReadOnly')
            : policy.writeApproval === 'all'
              ? t('policyAll')
              : policy.writeApproval === 'dangerous'
                ? t('policyDangerous')
                : t('policyOff');
        facts.push({ key: 'policy', label: t('writePolicy'), value: policyValue });
      }
      // The loopback URI is part of the client registration, so a login that
      // had to fall back to another port is worth showing, not hiding: the
      // configured port is what the next login asks for, the bound URI is what
      // the last one actually used.
      const configuredCallback = snapshot && snapshot.server && snapshot.server.callbackUrl ? snapshot.server.callbackUrl : null;
      const loginCallback = typeof login.redirectUrl === 'string' && login.redirectUrl.length > 0 ? login.redirectUrl : null;
      const callbackUrl =
        login.portFallback === true && loginCallback !== null ? loginCallback : configuredCallback || loginCallback;
      if (callbackUrl) {
        facts.push({
          key: 'callback',
          label: t('callback'),
          value: login.portFallback === true ? `${callbackUrl} · ${t('portFallback')}` : callbackUrl,
        });
      }
      if (snapshot && snapshot.skill && snapshot.skill.enabled !== false) {
        const names = Array.isArray(snapshot.skill.names) ? snapshot.skill.names : [];
        const count =
          typeof snapshot.skill.count === 'number'
            ? snapshot.skill.count
            : snapshot.skill.registered === true
              ? 1
              : 0;
        const skillValue =
          count > 0
            ? `${t('skillsCount', { count })}${names.length > 0 ? ` — ${names.join(', ')}` : ''}`
            : t('no');
        facts.push({ key: 'skill', label: t('skills'), value: skillValue });
      }
      if (connection.serverVersion) facts.push({ key: 'version', label: t('version'), value: connection.serverVersion });
      if (connection.lastSyncAt) {
        const at = Date.parse(connection.lastSyncAt);
        facts.push({
          key: 'lastSync',
          label: t('lastSync'),
          value: Number.isFinite(at) ? `${connection.lastSyncAt} · ${describeAgo(t, now - at)}` : connection.lastSyncAt,
        });
      }

      return {
        badge,
        facts,
        tools: tools.map((tool) => ({
          name: String((tool && tool.name) || ''),
          summary: String((tool && tool.description) || '').split('\n')[0],
          readOnly: tool && tool.readOnly === true,
        })),
        toolsShown: shown.map((tool) => ({
          name: String((tool && tool.name) || ''),
          summary: String((tool && tool.description) || '').split('\n')[0],
          readOnly: tool && tool.readOnly === true,
        })),
        toolsEmpty: shown.length === 0,
        toolsTitle: `${t('tools')} (${tools.length})`,
        toolsSummary: search.length > 0 ? t('toolsFiltered', { shown: shown.length, total: tools.length }) : null,
        query: search,
        loginPhase: login.phase,
        loginUrl: login.authorizationUrl || null,
        loginElapsed: login.phase === 'pending' && typeof login.startedAt === 'number' ? describeAgo(t, now - login.startedAt) : null,
        busyHint: t('busy'),
        canSignIn: login.phase !== 'pending',
        canSignOut: auth.configured === true,
        statePath,
        error: (snapshot && snapshot.lastError) || (login.phase === 'failed' ? login.error : null) || null,
        // A gateway/transport failure is temporary: the plugin retries on its
        // own, so the page says so instead of showing a bare red line.
        errorTransient: isTransientErrorKind(snapshot && snapshot.lastErrorKind),
      };
    }

    /** Small inline style helpers so the page needs no CSS asset. */
    const styles = {
      root: { display: 'flex', flexDirection: 'column', gap: '14px', maxWidth: '46rem' },
      header: { display: 'flex', flexDirection: 'column', gap: '4px' },
      title: { margin: 0, fontSize: '1.05rem', fontWeight: 600 },
      description: { margin: 0, fontSize: '0.85rem', color: 'var(--dsw-alias-text-secondary, #8b8f96)' },
      card: {
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
        padding: '14px',
        border: '1px solid var(--dsw-alias-border-default, rgba(127,127,127,0.22))',
        borderRadius: '12px',
      },
      badgeRow: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' },
      badgeTitle: { fontSize: '0.95rem', fontWeight: 600 },
      detail: { margin: 0, fontSize: '0.85rem', color: 'var(--dsw-alias-text-secondary, #8b8f96)' },
      facts: { display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px 14px', margin: 0, fontSize: '0.82rem' },
      factLabel: { color: 'var(--dsw-alias-text-tertiary, #8b8f96)', whiteSpace: 'nowrap' },
      factValue: { margin: 0, overflowWrap: 'anywhere', fontFamily: 'var(--dsw-font-mono, ui-monospace, monospace)' },
      actions: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' },
      pending: {
        display: 'flex',
        flexDirection: 'column',
        gap: '6px',
        padding: '10px 12px',
        borderRadius: '10px',
        background: 'var(--dsw-alias-fill-tertiary, rgba(127,127,127,0.10))',
        fontSize: '0.85rem',
      },
      error: { margin: 0, fontSize: '0.82rem', color: 'var(--dsw-alias-text-danger, #c0392b)', overflowWrap: 'anywhere' },
      link: { fontSize: '0.8rem', overflowWrap: 'anywhere' },
      toolList: {
        listStyle: 'none',
        margin: 0,
        padding: 0,
        display: 'flex',
        flexDirection: 'column',
        gap: '6px',
        maxHeight: '22rem',
        overflowY: 'auto',
      },
      toolRow: { display: 'flex', flexDirection: 'column', gap: '2px', fontSize: '0.82rem' },
      toolHead: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' },
      toolName: { fontFamily: 'var(--dsw-font-mono, ui-monospace, monospace)' },
      toolSummary: { color: 'var(--dsw-alias-text-tertiary, #8b8f96)' },
      sectionHead: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' },
      sectionTitle: { fontSize: '0.95rem', fontWeight: 600 },
      search: { maxWidth: '20rem' },
      muted: { fontSize: '0.78rem', color: 'var(--dsw-alias-text-tertiary, #8b8f96)' },
      copyRow: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' },
      busy: { fontSize: '0.8rem', color: 'var(--dsw-alias-text-tertiary, #8b8f96)' },
      // FlowUs tool-call rows follow the host ToolRow rhythm: a quiet 24px
      // line with a leading glyph, a stable title, a muted summary and, when
      // the result carries links, DSH-style rounded pills. Raw payloads are
      // deliberately not rendered here; the model still receives them.
      flowusRow: {
        display: 'flex',
        flexDirection: 'column',
        gap: '2px',
        padding: '2px 0',
        fontSize: 'var(--dsh-content-font-size-secondary, 13px)',
        lineHeight: 'calc(24px + var(--dsh-content-font-delta, 0px))',
        color: 'var(--dsw-alias-label-secondary, #61666b)',
      },
      flowusRowHead: { display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, flexWrap: 'wrap' },
      flowusRowIcon: { flex: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '16px', height: '16px', color: 'var(--dsw-alias-label-tertiary, #81858c)' },
      flowusRowTitle: { fontWeight: 400, color: 'var(--dsw-alias-label-secondary, #61666b)', whiteSpace: 'nowrap' },
      flowusRowSep: { flex: 'none', width: '2px', height: '2px', borderRadius: '1px', margin: '0 2px', background: 'var(--dsw-alias-label-caption, #a0a4aa)' },
      flowusRowSummary: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--dsw-alias-label-tertiary, #81858c)' },
      flowusRowSummaryError: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--dsw-alias-state-error-primary, #c0392b)' },
      flowusRowState: { fontSize: '12px', color: 'var(--dsw-alias-label-tertiary, #81858c)', whiteSpace: 'nowrap' },
      flowusRowError: { fontSize: '12px', color: 'var(--dsw-alias-state-error-primary, #c0392b)', whiteSpace: 'nowrap' },
      flowusRowButtons: { display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '2px', paddingLeft: '22px' },
      flowusPill: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        height: '24px',
        maxWidth: '100%',
        padding: '0 8px',
        border: 'none',
        borderRadius: '999px',
        background: 'var(--dsw-alias-bg-layer-2, rgba(127,127,127,0.10))',
        color: 'var(--dsw-alias-label-secondary, #61666b)',
        fontSize: '12px',
        lineHeight: '18px',
        textDecoration: 'none',
        cursor: 'pointer',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
      },
      flowusPillStatic: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        height: '24px',
        maxWidth: '100%',
        padding: '0 8px',
        border: 'none',
        borderRadius: '999px',
        background: 'var(--dsw-alias-bg-layer-2, rgba(127,127,127,0.10))',
        color: 'var(--dsw-alias-label-secondary, #61666b)',
        fontSize: '12px',
        lineHeight: '18px',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
      },
      flowusPillIcon: { flex: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '12px', height: '12px' },
      // Composer page-scope picker: a DSH-style pill chip and a portaled popover.
      scopeChip: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        height: '24px',
        padding: '0 8px',
        border: 'none',
        borderRadius: '999px',
        background: 'var(--dsw-alias-bg-layer-2, rgba(127,127,127,0.10))',
        color: 'var(--dsw-alias-label-secondary, #61666b)',
        fontSize: '12px',
        lineHeight: '18px',
        cursor: 'pointer',
        whiteSpace: 'nowrap',
      },
      scopeChipActive: {
        background: 'var(--dsw-alias-button-ghost-active-fill, rgba(127,127,127,0.16))',
        color: 'var(--dsw-alias-label-primary, #0f1115)',
        boxShadow: 'inset 0 0 0 1px var(--dsw-alias-button-ghost-active-border, rgba(127,127,127,0.22))',
      },
      scopePopover: {
        position: 'fixed',
        zIndex: 1000,
        width: '360px',
        maxWidth: 'calc(100vw - 24px)',
        maxHeight: 'min(460px, calc(100vh - 24px))',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        padding: '12px',
        borderRadius: 'var(--dsw-radius-lg, 12px)',
        border: '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,0.22))',
        background: 'var(--dsw-alias-bg-layer-2, #ffffff)',
        color: 'var(--dsw-alias-label-primary, #0f1115)',
        boxShadow: '0 12px 32px rgba(0,0,0,0.16)',
        fontFamily: 'var(--dsw-font-family, inherit)',
        fontSize: '13px',
        lineHeight: '1.45',
      },
      scopeHeader: { display: 'flex', flexDirection: 'column', gap: '4px' },
      scopeTitle: { margin: 0, fontSize: '14px', fontWeight: 600 },
      scopeDescription: { margin: 0, fontSize: '12px', color: 'var(--dsw-alias-label-tertiary, #81858c)' },
      scopeSearch: {
        width: '100%',
        height: '30px',
        padding: '0 10px',
        borderRadius: '8px',
        border: '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,0.22))',
        background: 'var(--dsw-alias-bg-base, transparent)',
        color: 'inherit',
        font: 'inherit',
        fontSize: '12px',
        outline: 'none',
      },
      scopeList: { display: 'flex', flexDirection: 'column', gap: '2px', overflowY: 'auto', maxHeight: '240px', margin: '0 -4px', padding: '0 4px' },
      scopeRow: { display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 8px', borderRadius: '8px', cursor: 'pointer', color: 'var(--dsw-alias-label-secondary, #61666b)', fontSize: '12px' },
      scopeRowTitle: { flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
      scopeRowType: { flex: 'none', fontSize: '11px', color: 'var(--dsw-alias-label-tertiary, #81858c)' },
      scopeFooter: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', paddingTop: '2px' },
      scopeFooterText: { fontSize: '12px', color: 'var(--dsw-alias-label-tertiary, #81858c)' },
      scopeFooterActions: { display: 'flex', gap: '6px' },
      scopeAction: { height: '26px', padding: '0 10px', border: 'none', borderRadius: '8px', background: 'transparent', color: 'var(--dsw-alias-label-secondary, #61666b)', fontSize: '12px', cursor: 'pointer' },
      scopeActionPrimary: { height: '26px', padding: '0 10px', border: 'none', borderRadius: '8px', background: 'var(--dsw-alias-button-primary-fill, #0f1115)', color: 'var(--dsw-alias-label-primary-foreground, #ffffff)', fontSize: '12px', cursor: 'pointer' },
      scopeMessage: { margin: 0, fontSize: '12px', color: 'var(--dsw-alias-label-tertiary, #81858c)' },
      scopeMessageError: { margin: 0, fontSize: '12px', color: 'var(--dsw-alias-state-error-primary, #c0392b)' },
    };

    /**
     * Render the Settings → FlowUs page.
     * @param {object} props - framework props; `t` comes from the `settings.flowus` dictionary.
     * @returns {object} the React element tree.
     */
    function FlowusSettingsPage(props) {
      const t = props.t || ((key) => key);
      const [state, setState] = react.useState({ phase: 'loading', snapshot: undefined, error: undefined, query: '', copied: undefined });
      const [busy, setBusy] = react.useState(undefined);
      const query = typeof state.query === 'string' ? state.query : '';

      const refresh = react.useCallback(async () => {
        try {
          const snapshot = await api.status();
          setState((previous) => ({ ...previous, phase: 'ready', snapshot, error: undefined }));
        } catch (error) {
          setState((previous) => ({
            ...previous,
            phase: previous.snapshot ? 'ready' : 'failed',
            error: (error && error.message) || String(error),
          }));
        }
      }, []);

      react.useEffect(() => {
        void refresh();
        // Returning to the tab refreshes immediately instead of waiting for the
        // next poll; a hidden tab does no polling work at all.
        if (typeof document === 'undefined') return undefined;
        const onVisibility = () => {
          if (document.visibilityState === 'visible') void refresh();
        };
        document.addEventListener('visibilitychange', onVisibility);
        return () => document.removeEventListener('visibilitychange', onVisibility);
      }, [refresh]);

      const phase = state.snapshot && state.snapshot.login ? state.snapshot.login.phase : 'idle';
      react.useEffect(() => {
        if (phase !== 'pending') return undefined;
        const timer = setInterval(() => {
          if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
          void refresh();
        }, LOGIN_POLL_MS);
        return () => clearInterval(timer);
      }, [phase, refresh]);

      const run = react.useCallback(
        (action) => async () => {
          setBusy(action);
          try {
            const snapshot = await api[action]();
            setState((previous) => ({ ...previous, phase: 'ready', snapshot, error: undefined }));
          } catch (error) {
            setState((previous) => ({ ...previous, error: (error && error.message) || String(error) }));
          } finally {
            setBusy(undefined);
          }
        },
        [],
      );

      /** Copy one value and show transient feedback; a blocked clipboard is not an error. */
      const copy = react.useCallback(async (label, value) => {
        if (typeof navigator === 'undefined' || !navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') return;
        try {
          await navigator.clipboard.writeText(value);
          setState((previous) => ({ ...previous, copied: label }));
        } catch {
          /* the value stays on screen; nothing to recover */
        }
      }, []);

      if (state.phase === 'loading') {
        return jsx('div', { style: styles.root, children: jsx('p', { style: styles.detail, children: t('loading') }) });
      }

      const model = statusViewModel(state.snapshot, t, query);
      const copied = typeof state.copied === 'string' ? state.copied : undefined;
      const children = [
        jsxs('header', {
          key: 'header',
          style: styles.header,
          children: [
            jsx('h2', { key: 'title', style: styles.title, children: t('title') }),
            jsx('p', { key: 'description', style: styles.description, children: t('description') }),
          ],
        }),
        jsxs('section', {
          key: 'status',
          style: styles.card,
          children: [
            jsxs('div', {
              key: 'badge',
              style: styles.badgeRow,
              children: [
                jsx(StateDot, { state: model.badge.dot }),
                jsx('span', { style: styles.badgeTitle, children: model.badge.title }),
                model.badge.tag ? jsx(Tag, { tone: model.badge.tone, children: model.badge.tag }) : null,
              ],
            }),
            jsx('p', {
              key: 'detail',
              style: styles.detail,
              role: 'status',
              'aria-live': model.loginPhase === 'pending' ? 'polite' : 'off',
              children: model.badge.detail,
            }),
            jsx('dl', {
              key: 'facts',
              style: styles.facts,
              children: model.facts.flatMap((fact) => {
                const label = jsx('dt', { key: `${fact.key}-label`, style: styles.factLabel, children: fact.label });
                if (!fact.copy) return [label, jsx('dd', { key: `${fact.key}-value`, style: styles.factValue, children: fact.value })];
                return [
                  label,
                  jsxs(
                    'dd',
                    {
                      key: `${fact.key}-value`,
                      style: styles.factValue,
                      children: [
                        jsx('span', { children: fact.value }),
                        jsx(Button, {
                          variant: 'ghost',
                          size: 'sm',
                          title: t('copyStatePath'),
                          onClick: () => copy(fact.key, fact.copy),
                          children: copied === fact.key ? t('copied') : t('copy'),
                        }),
                      ],
                    },
                  ),
                ];
              }),
            }),
            model.loginPhase === 'pending'
              ? jsxs('div', {
                  key: 'pending',
                  style: styles.pending,
                  children: [
                    jsx('span', {
                      children: model.loginElapsed
                        ? `${t('loginPending')} ${t('loginWaiting', { time: model.loginElapsed })}.`
                        : t('loginPending'),
                    }),
                    model.loginUrl
                      ? jsxs('span', {
                          style: styles.copyRow,
                          children: [
                            jsx('a', { href: model.loginUrl, target: '_blank', rel: 'noreferrer', style: styles.link, children: model.loginUrl }),
                            jsx(Button, {
                              variant: 'ghost',
                              size: 'sm',
                              title: t('copyLoginUrl'),
                              onClick: () => copy('login', model.loginUrl),
                              children: copied === 'login' ? t('copied') : t('copy'),
                            }),
                          ],
                        })
                      : null,
                  ],
                })
              : null,
            model.error
              ? jsx('p', {
                  key: 'error',
                  style: styles.error,
                  role: 'alert',
                  children: `${t('lastError')}: ${model.error}${model.errorTransient ? ` — ${t('retryingAutomatically')}` : ''}`,
                })
              : null,
            jsxs('div', {
              key: 'actions',
              style: styles.actions,
              children: [
                jsx(Button, {
                  variant: model.canSignOut ? 'outline' : 'primary',
                  size: 'sm',
                  disabled: busy !== undefined || !model.canSignIn,
                  onClick: run('login'),
                  children: model.canSignOut ? t('signInAgain') : t('signIn'),
                }),
                model.loginPhase === 'pending'
                  ? jsx(Button, { size: 'sm', disabled: busy !== undefined, onClick: run('cancelLogin'), children: t('cancelLogin') })
                  : null,
                jsx(Button, { size: 'sm', title: t('reloadHint'), disabled: busy !== undefined, onClick: run('reload'), children: t('reload') }),
                model.canSignOut
                  ? jsx(Button, { variant: 'outline', size: 'sm', title: t('logoutHint'), disabled: busy !== undefined, onClick: run('logout'), children: t('logout') })
                  : null,
                jsx(Button, { variant: 'ghost', size: 'sm', disabled: busy !== undefined, onClick: refresh, children: t('refresh') }),
                busy !== undefined ? jsx('span', { style: styles.busy, children: model.busyHint }) : null,
              ],
            }),
          ],
        }),
        jsxs('section', {
          key: 'tools',
          style: styles.card,
          children: [
            jsxs('div', {
              key: 'toolsHead',
              style: styles.sectionHead,
              children: [
                jsx('span', { style: styles.sectionTitle, children: model.toolsTitle }),
                model.toolsSummary ? jsx('span', { style: styles.muted, children: model.toolsSummary }) : null,
              ],
            }),
            jsx(Input, {
              type: 'search',
              value: query,
              placeholder: t('toolsSearch'),
              'aria-label': t('toolsSearch'),
              style: styles.search,
              onChange: (event) => setState((previous) => ({ ...previous, query: event && event.target ? event.target.value : '' })),
            }),
            model.toolsEmpty
              ? jsx('p', { style: styles.detail, children: query.length > 0 ? t('toolsNoMatch', { query }) : t('noTools') })
              : jsx('ul', {
                  style: styles.toolList,
                  children: model.toolsShown.map((tool) =>
                    jsxs(
                      'li',
                      {
                        style: styles.toolRow,
                        children: [
                          jsxs('span', {
                            style: styles.toolHead,
                            children: [
                              jsx('span', { style: styles.toolName, children: tool.name }),
                              // The read-only label uses the neutral capsule: the
                              // primitives' `quiet` tone carries no fill, so it
                              // reads as unstyled text next to the write tag.
                              jsx(Tag, { tone: tool.readOnly ? 'neutral' : 'warning', children: tool.readOnly ? t('readOnly') : t('write') }),
                            ],
                          }),
                          tool.summary ? jsx('span', { style: styles.toolSummary, children: tool.summary }) : null,
                        ],
                      },
                      tool.name,
                    ),
                  ),
                }),
          ],
        }),
      ];

      return jsxs('div', { style: styles.root, children });
    }

    /** The 46 FlowUs MCP tools, in the order the server publishes them. */
    const FLOWUS_TOOL_NAMES = [
      'flowus_help',
      'flowus_trash_page',
      'flowus_restore_page',
      'flowus_trash_block',
      'flowus_restore_block',
      'flowus_search_text',
      'flowus_search_semantic',
      'flowus_list_pages',
      'flowus_get_current_user',
      'flowus_get_user',
      'flowus_get_page',
      'flowus_create_page',
      'flowus_update_page',
      'flowus_move_page',
      'flowus_get_page_property',
      'flowus_create_mind_map',
      'flowus_get_mind_map',
      'flowus_edit_mind_map',
      'flowus_get_page_markdown',
      'flowus_get_block',
      'flowus_get_block_children',
      'flowus_append_block_children',
      'flowus_update_block',
      'flowus_create_database',
      'flowus_get_database',
      'flowus_update_database',
      'flowus_query_database',
      'flowus_mutate_database',
      'flowus_list_database_views',
      'flowus_get_database_view',
      'flowus_create_database_view',
      'flowus_update_database_view',
      'flowus_create_file_upload',
      'flowus_append_chatgpt_image',
      'flowus_append_hosted_file',
      'flowus_append_external_media',
      'flowus_duplicate_page',
      'flowus_edit_page_text',
      'flowus_fetch',
      'flowus_get_space',
      'flowus_list_workspace_directory',
      'flowus_list_users',
      'flowus_list_team_pages',
      'flowus_list_private_pages',
      'flowus_list_share_pages',
      'flowus_list_favorite_pages',
    ];

    /** Wire keys of the keyed `tool.call.toolview` slot: the default namespace. */
    const FLOWUS_TOOL_KEYS = FLOWUS_TOOL_NAMES.map((name) => `mcp__flowus__${name}`);

    /** Argument keys worth showing as the call's subject, most specific first. */
    // Only human-readable subjects feed the row summary; ids and bare URLs stay out.
    const TOOL_TARGET_KEYS = ['query', 'title', 'name'];


    /** Kinds the host's presentationMeta may carry; anything else falls back. */
    const META_KINDS = ['page', 'database', 'block', 'mind_map', 'workspace', 'workspace_directory', 'list', 'search', 'error', 'other'];

    /**
     * Parse the raw JSON arguments text of a tool call, tolerating the partial
     * prefixes streaming produces. Returns `undefined` when nothing is usable yet.
     * @param {unknown} raw
     * @returns {Record<string, unknown> | undefined}
     */
    function parseToolArgs(raw) {
      if (typeof raw !== 'string') return undefined;
      const trimmed = raw.trim();
      if (trimmed.length === 0) return undefined;
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
      } catch {
        // A streaming prefix is not JSON yet: no target can be shown.
      }
      return undefined;
    }

    /**
     * Human action label for a wire tool name: the `flowus_` prefix is noise.
     * @param {string} toolName
     * @returns {string}
     */
    function toolActionLabel(toolName) {
      const raw = String(toolName || '').replace(/^mcp__[A-Za-z0-9_-]+__/u, '');
      const rest = raw.replace(/^flowus_/u, '');
      return rest.replace(/_/gu, ' ').trim() || raw || 'tool';
    }

    /**
     * First usable string argument among the subject keys, bounded for a row title.
     * @param {Record<string, unknown> | undefined} args
     * @returns {string | undefined}
     */
    function toolTargetFromArgs(args) {
      if (!args) return undefined;
      for (const key of TOOL_TARGET_KEYS) {
        const value = args[key];
        const text = typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
        if (text.length > 0) return text.length > 60 ? `${text.slice(0, 60)}…` : text;
      }
      return undefined;
    }

    /**
     * Validate the host's presentation metadata. Only whitelisted, bounded
     * fields survive; any malformed value makes the whole meta unusable (the
     * row then falls back to arguments and content only).
     * @param {unknown} rawMeta
     * @returns {Record<string, any> | undefined}
     */
    function normalizeMeta(rawMeta) {
      if (!rawMeta || typeof rawMeta !== 'object' || Array.isArray(rawMeta)) return undefined;
      /** @type {Record<string, any>} */
      const meta = /** @type {Record<string, any>} */ (rawMeta);
      if (meta.v !== 1 || typeof meta.tool !== 'string' || meta.tool.length === 0) return undefined;
      if (!META_KINDS.includes(meta.kind)) return undefined;
      const clean = { v: 1, tool: meta.tool.slice(0, 80), kind: meta.kind };
      for (const key of ['title', 'id', 'url', 'object']) {
        const max = key === 'url' ? 300 : key === 'id' ? 80 : key === 'object' ? 32 : 120;
        if (typeof meta[key] === 'string' && meta[key].length > 0) clean[key] = meta[key].slice(0, max);
      }
      if (clean.url && !/^https?:\/\//u.test(clean.url)) delete clean.url;
      if (typeof meta.count === 'number' && Number.isFinite(meta.count) && meta.count >= 0) clean.count = Math.floor(meta.count);
      if (meta.hasMore === true) clean.hasMore = true;
      if (Array.isArray(meta.items)) {
        const items = [];
        for (const entry of meta.items.slice(0, 5)) {
          if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
          const item = {};
          if (typeof entry.object === 'string' && entry.object.length > 0) item.object = entry.object.slice(0, 32);
          if (typeof entry.id === 'string' && entry.id.length > 0) item.id = entry.id.slice(0, 80);
          if (typeof entry.title === 'string' && entry.title.length > 0) item.title = entry.title.slice(0, 120);
          if (typeof entry.url === 'string' && /^https?:\/\//u.test(entry.url)) item.url = entry.url.slice(0, 300);
          items.push(item);
        }
        if (items.length > 0) clean.items = items;
      }
      return clean;
    }

    /**
     * Join the text projections of a settled result.
     * @param {object | undefined} block
     * @returns {string}
     */
    function toolResultText(block) {
      if (!block || typeof block !== 'object') return '';
      const parts = [];
      if (Array.isArray(block.content)) {
        for (const part of block.content) {
          if (part && part.type === 'text' && typeof part.text === 'string') parts.push(part.text);
        }
      }
      if (parts.length === 0 && block.error && typeof block.error === 'object') {
        parts.push(`${block.error.name || 'Error'}${block.error.code ? `: ${block.error.code}` : ''}`);
      }
      return parts.join('\n');
    }

    /**
     * Derive the compact, replay-stable row model for one FlowUs tool call.
     * Pure: it reads only the phase, the call block and the dictionary reader.
     * The model intentionally carries no raw payload: the conversation row is
     * a quiet summary, not a data viewer.
     * @param {'preparing' | 'start' | 'result'} phase
     * @param {object | undefined} block
     * @param {string} toolName
     * @param {(key: string, values?: Record<string, string | number>) => string} [t]
     * @returns {object}
     */
    function toolRowModel(phase, block, toolName, t) {
      const translate = typeof t === 'function' ? t : (key) => key;
      const action = toolActionLabel(toolName || (block && block.name) || '');
      const rawArgs =
        phase !== 'preparing'
          ? typeof (block && block.argsRaw) === 'string'
            ? block.argsRaw
            : block && block.call && typeof block.call.argsRaw === 'string'
              ? block.call.argsRaw
              : ''
          : '';
      // Preparing exposes a lazy, possibly-partial argument reader instead of
      // raw JSON. Reading a field is total and never throws; fall back to
      // rawArgs when the block is a plain object (tests and older shapes).
      const lazyArgs = phase === 'preparing' && block && block.args && typeof block.args === 'object' ? block.args : undefined;
      let target = toolTargetFromArgs(parseToolArgs(rawArgs));
      if (!target && lazyArgs) {
        for (const key of TOOL_TARGET_KEYS) {
          const value = typeof lazyArgs.text === 'function' ? lazyArgs.text(key) : lazyArgs[key];
          const text = typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
          if (text.length > 0) {
            target = text.length > 60 ? `${text.slice(0, 60)}…` : text;
            break;
          }
        }
      }
      const settled = phase === 'result' || (block && block.kind === 'tool-result');
      const isError = settled && (block && block.isError === true || block && block.error !== undefined && block.error.code !== 'interrupted');
      const stopped = settled && block && block.error && block.error.code === 'interrupted';
      const state = stopped ? 'stopped' : isError ? 'error' : settled ? 'done' : 'running';
      const meta = settled ? normalizeMeta(block && block.meta) : undefined;
      const text = settled ? toolResultText(block) : '';
      const firstLine = text.split('\n').find((line) => line.trim().length > 0) || '';
      const errorLine = isError ? (firstLine || (block && block.error ? `${block.error.name || 'Error'} ${block.error.code || ''}`.trim() : '') || translate('toolError')) : null;
      const title = translate('toolTitle', { action });
      let summary = '';
      let summaryTone = 'normal';
      /** @type {Array<{ key: string, text: string, url?: string, icon?: 'external' }>} */
      const buttons = [];
      if (isError) {
        summary = errorLine || translate('toolError');
        summaryTone = 'error';
      } else if (meta) {
        if (meta.kind === 'page' || meta.kind === 'database' || meta.kind === 'block' || meta.kind === 'mind_map') {
          summary = meta.title || target || '';
          if (meta.url) buttons.push({ key: 'open', text: translate('toolOpen'), url: meta.url, icon: 'external' });
        } else if (meta.kind === 'search' || meta.kind === 'list') {
          const count = typeof meta.count === 'number' ? meta.count : 0;
          summary = translate('toolResults', { count });
          if (meta.hasMore) summary = `${summary} · ${translate('toolMore')}`;
          for (const [index, item] of (meta.items || []).entries()) {
            const name = item.title || item.id || item.object || '';
            if (!name) continue;
            buttons.push({ key: `item-${index}`, text: name, ...(item.url ? { url: item.url, icon: 'external' } : {}) });
          }
        } else if (meta.kind === 'workspace_directory') {
          summary = translate('toolDirectory', { count: typeof meta.count === 'number' ? meta.count : 0 });
        } else if (meta.kind === 'workspace') {
          summary = meta.title || '';
        } else if (meta.kind === 'error') {
          summary = meta.title || errorLine || translate('toolError');
          summaryTone = 'error';
        } else {
          summary = target || '';
        }
      } else if (target) {
        summary = target;
      }
      return {
        action,
        state,
        title,
        summary,
        summaryTone,
        buttons,
        meta,
        target,
        errorLine,
        stateLabel: state === 'stopped' ? translate('toolStopped') : isError ? translate('toolFailed') : state === 'done' ? '' : phase === 'preparing' ? translate('toolPreparing') : translate('toolRunning'),
      };
    }

    /** Small document glyph that matches the 16px leading box of DSH tool rows. */
    function flowusGlyph() {
      return jsx('svg', {
        viewBox: '0 0 16 16',
        width: 14,
        height: 14,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.2,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        children: [
          jsx('rect', { key: 'page', x: 2.5, y: 1.5, width: 11, height: 13, rx: 2.5 }),
          jsx('path', { key: 'lines', d: 'M5 5.5h6M5 8h6M5 10.5h4' }),
        ],
      });
    }

    /** Tiny external-link glyph used inside the rounded FlowUs pills. */
    function externalLinkIcon() {
      return jsx('svg', {
        viewBox: '0 0 12 12',
        width: 12,
        height: 12,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.2,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        children: [
          jsx('path', { key: 'box', d: 'M5 2.5H2.5a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V7' }),
          jsx('path', { key: 'arrow', d: 'M7 1.5h3.5V5M10.5 1.5 5.5 6.5' }),
        ],
      });
    }

    /**
     * Render one FlowUs tool call. Registered under the default namespace's
     * wire names in the keyed `tool.call.toolview` slot.
     * @param {object} props - ToolCallOwnerProps plus the locale seat.
     * @returns {object} the React element tree.
     */
    function FlowusToolRow(props) {
      const safe = props && typeof props === 'object' ? props : {};
      const t = typeof safe.t === 'function' ? safe.t : (key) => key;
      const phase = safe.phase === 'preparing' || safe.phase === 'start' ? safe.phase : 'result';
      const block = safe.block;
      const model = toolRowModel(phase, block, safe.toolName || (block && block.name) || '', t);
      const headChildren = [
        jsx('span', { key: 'icon', style: styles.flowusRowIcon, 'aria-hidden': true, children: flowusGlyph() }),
        jsx('span', { key: 'title', style: styles.flowusRowTitle, children: model.title }),
      ];
      if (model.summary) {
        headChildren.push(jsx('span', { key: 'sep', style: styles.flowusRowSep, 'aria-hidden': true }));
        headChildren.push(jsx('span', { key: 'summary', style: model.summaryTone === 'error' ? styles.flowusRowSummaryError : styles.flowusRowSummary, title: model.summary, children: model.summary }));
      }
      if (model.stateLabel) {
        headChildren.push(jsx('span', { key: 'state', style: model.state === 'error' ? styles.flowusRowError : styles.flowusRowState, children: model.stateLabel }));
      }
      const children = [jsxs('div', { key: 'head', style: styles.flowusRowHead, children: headChildren })];
      if (model.buttons.length > 0) {
        children.push(
          jsx('div', {
            key: 'buttons',
            style: styles.flowusRowButtons,
            children: model.buttons.map((button) => {
              const content = [
                button.icon === 'external' ? jsx('span', { key: 'icon', style: styles.flowusPillIcon, 'aria-hidden': true, children: externalLinkIcon() }) : null,
                jsx('span', { key: 'text', children: button.text }),
              ];
              if (button.url) {
                return jsx('a', {
                  key: button.key,
                  href: button.url,
                  target: '_blank',
                  rel: 'noreferrer',
                  style: styles.flowusPill,
                  title: button.url,
                  children: content,
                });
              }
              return jsx('span', { key: button.key, style: styles.flowusPillStatic, children: content });
            }),
          }),
        );
      }
      return jsx('div', { style: styles.flowusRow, 'data-flowus-tool': model.action, 'data-flowus-state': model.state, children });
    }

    /**
     * Composer chip and popover for choosing the FlowUs pages visible in this
     * conversation. The host enforces the selection; this component only edits
     * it through the scope API.
     * @param {object} props - conversation.input.left props plus the locale seat.
     * @returns {object} the React element tree.
     */
    function FlowusScopePicker(props) {
      const safe = props && typeof props === 'object' ? props : {};
      const t = typeof safe.t === 'function' ? safe.t : (key) => key;
      const sessionId = typeof safe.sessionId === 'string' ? safe.sessionId : '';
      const [open, setOpen] = react.useState(false);
      const [loading, setLoading] = react.useState(false);
      const [available, setAvailable] = react.useState([]);
      const [selected, setSelected] = react.useState([]);
      const [query, setQuery] = react.useState('');
      const [error, setError] = react.useState('');
      const [saving, setSaving] = react.useState(false);
      const [anchor, setAnchor] = react.useState(null);
      const buttonRef = react.useRef(null);
      const popoverRef = react.useRef(null);

      const load = react.useCallback(async () => {
        if (!sessionId) return;
        setLoading(true);
        setError('');
        try {
          const snapshot = await api.scope(sessionId, true);
          setAvailable(Array.isArray(snapshot?.available) ? snapshot.available : []);
          setSelected(Array.isArray(snapshot?.selected) ? snapshot.selected : []);
          if (snapshot?.error) setError(String(snapshot.error));
        } catch (err) {
          setError((err && err.message) || t('scopeError'));
        } finally {
          setLoading(false);
        }
      }, [sessionId, t]);

      react.useEffect(() => {
        if (!sessionId) return undefined;
        let cancelled = false;
        api.scope(sessionId, false).then((snapshot) => {
          if (cancelled) return;
          setSelected(Array.isArray(snapshot?.selected) ? snapshot.selected : []);
        }).catch(() => {});
        return () => { cancelled = true; };
      }, [sessionId]);

      react.useEffect(() => {
        if (!open || typeof document === 'undefined') return undefined;
        const onPointer = (event) => {
          if (popoverRef.current?.contains?.(event.target) || buttonRef.current?.contains?.(event.target)) return;
          setOpen(false);
        };
        const onKey = (event) => { if (event.key === 'Escape') setOpen(false); };
        document.addEventListener('mousedown', onPointer);
        document.addEventListener('keydown', onKey);
        return () => {
          document.removeEventListener('mousedown', onPointer);
          document.removeEventListener('keydown', onKey);
        };
      }, [open]);

      const openPicker = () => {
        if (!sessionId) return;
        const rect = buttonRef.current?.getBoundingClientRect?.();
        if (rect) setAnchor({ left: rect.left, bottom: (typeof window !== 'undefined' ? window.innerHeight : 0) - rect.top + 8 });
        setOpen(true);
        void load();
      };

      const toggle = async (page) => {
        if (saving) return;
        const previous = selected;
        const next = previous.some((entry) => entry.id === page.id) ? previous.filter((entry) => entry.id !== page.id) : [...previous, page];
        setSelected(next);
        setSaving(true);
        setError('');
        try {
          const snapshot = await api.setScope(sessionId, next);
          setSelected(Array.isArray(snapshot?.selected) ? snapshot.selected : next);
        } catch (err) {
          setSelected(previous);
          setError((err && err.message) || t('scopeError'));
        } finally {
          setSaving(false);
        }
      };

      const clear = async () => {
        if (saving) return;
        const previous = selected;
        setSelected([]);
        setSaving(true);
        setError('');
        try {
          const snapshot = await api.clearScope(sessionId);
          setSelected(Array.isArray(snapshot?.selected) ? snapshot.selected : []);
        } catch (err) {
          setSelected(previous);
          setError((err && err.message) || t('scopeError'));
        } finally {
          setSaving(false);
        }
      };

      const selectAll = async () => {
        if (saving || available.length === 0) return;
        const previous = selected;
        const next = available;
        setSelected(next);
        setSaving(true);
        setError('');
        try {
          const snapshot = await api.setScope(sessionId, next);
          setSelected(Array.isArray(snapshot?.selected) ? snapshot.selected : next);
        } catch (err) {
          setSelected(previous);
          setError((err && err.message) || t('scopeError'));
        } finally {
          setSaving(false);
        }
      };

      const filtered = react.useMemo(() => {
        const needle = query.trim().toLowerCase();
        if (!needle) return available;
        return available.filter((page) => `${page.title || ''} ${page.id || ''}`.toLowerCase().includes(needle));
      }, [available, query]);

      const label = selected.length > 0 ? t('scopeChipCount', { count: selected.length }) : t('scopeChipNone');
      const chip = jsxs('button', {
        ref: buttonRef,
        type: 'button',
        style: selected.length > 0 ? { ...styles.scopeChip, ...styles.scopeChipActive } : styles.scopeChip,
        onClick: open ? () => setOpen(false) : openPicker,
        'aria-haspopup': 'dialog',
        'aria-expanded': open,
        title: t('scopeTitle'),
        children: [
          jsx('span', { style: styles.flowusPillIcon, 'aria-hidden': true, children: flowusGlyph() }),
          jsx('span', { children: label }),
        ],
      });
      if (!open) return chip;

      const viewportWidth = typeof window !== 'undefined' && Number.isFinite(window.innerWidth) ? window.innerWidth : 1024;
      const popoverStyle = {
        ...styles.scopePopover,
        ...(anchor ? { left: Math.max(12, Math.min(anchor.left, viewportWidth - 372)), bottom: anchor.bottom } : { left: 12, bottom: 80 }),
      };
      const rows = filtered.map((page) => {
        const checked = selected.some((entry) => entry.id === page.id);
        return jsxs('label', {
          key: page.id,
          style: styles.scopeRow,
          children: [
            jsx('input', { type: 'checkbox', checked, onChange: () => { void toggle(page); }, style: { accentColor: 'var(--dsw-alias-brand-primary, #0f1115)', margin: 0 } }),
            jsx('span', { style: styles.scopeRowTitle, title: page.title, children: page.title }),
            page.type ? jsx('span', { style: styles.scopeRowType, children: page.type }) : null,
          ],
        });
      });
      const body = loading
        ? jsx('p', { style: styles.scopeMessage, children: t('scopeLoading') })
        : error
          ? jsx('p', { style: styles.scopeMessageError, role: 'alert', children: error })
          : available.length === 0 || rows.length === 0
            ? jsx('p', { style: styles.scopeMessage, children: t('scopeEmpty') })
            : jsx('div', { style: styles.scopeList, children: rows });
      const allSelected = available.length > 0 && available.every((page) => selected.some((entry) => entry.id === page.id));
      const footerText = saving ? t('scopeSaving') : selected.length > 0 ? t('scopeSelected', { count: selected.length }) : t('scopeNoneSelected');
      const popover = jsxs('div', {
        ref: popoverRef,
        role: 'dialog',
        'aria-label': t('scopeTitle'),
        style: popoverStyle,
        children: [
          jsxs('div', { style: styles.scopeHeader, children: [
            jsx('p', { style: styles.scopeTitle, children: t('scopeTitle') }),
            jsx('p', { style: styles.scopeDescription, children: t('scopeDescription') }),
          ] }),
          jsx('input', { type: 'search', value: query, onChange: (event) => setQuery(event.target.value), placeholder: t('scopeSearch'), 'aria-label': t('scopeSearch'), style: styles.scopeSearch }),
          body,
          jsxs('div', { style: styles.scopeFooter, children: [
            jsx('span', { style: styles.scopeFooterText, children: footerText }),
            jsxs('div', { style: styles.scopeFooterActions, children: [
              jsx('button', { type: 'button', style: styles.scopeAction, disabled: saving || loading || available.length === 0 || allSelected, onClick: () => { void selectAll(); }, children: allSelected ? t('scopeAllSelected') : t('scopeSelectAll') }),
              jsx('button', { type: 'button', style: styles.scopeAction, disabled: saving || selected.length === 0, onClick: () => { void clear(); }, children: t('scopeClear') }),
              jsx('button', { type: 'button', style: styles.scopeActionPrimary, onClick: () => setOpen(false), children: t('scopeDone') }),
            ] }),
          ] }),
        ],
      });
      const portalTarget = typeof document !== 'undefined' ? document.body : null;
      const rendered = portalTarget && ReactDOM && typeof ReactDOM.createPortal === 'function' ? ReactDOM.createPortal(popover, portalTarget) : popover;
      return jsxs(Fragment, { children: [chip, rendered] });
    }
    /** Required browser-side services: the slot registry and the dictionary registry. */
    const inject = ['slots', 'locale'];

    /**
     * Register the dictionaries and contribute the settings page.
     * @param {object} ctx - the browser plugin context.
     */
    function apply(ctx) {
      const t = ctx.locale.bind(NS);
      ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'dsh-flowus: dictionaries');
      ctx.effect(
        () =>
          ctx.slots.inject('settings.section', () =>
            ctx.slots.register(
              {
                name: 'settings.section',
                id: 'flowus',
                order: 32,
                label: () => t('nav'),
                locale: NS,
                inject: () => ({}),
              },
              FlowusSettingsPage,
            ),
          ),
        'dsh-flowus: settings page',
      );
      // Wire the FlowUs tool names into the keyed `tool.call.toolview` slot, so
      // each call renders as a compact card instead of the generic row. The
      // slot is declared by `dsh-client-ui-tool`; `slots.inject` waits for that
      // declaration, and the injected callback owns this entry's lifetime.
      ctx.effect(
        () =>
          ctx.slots.inject('tool.call.toolview', () => {
            const disposers = [];
            for (const key of FLOWUS_TOOL_KEYS) {
              disposers.push(
                ctx.slots.register(
                  {
                    name: 'tool.call.toolview',
                    key,
                    locale: NS,
                  },
                  FlowusToolRow,
                ),
              );
            }
            return () => {
              while (disposers.length > 0) {
                const release = disposers.pop();
                try {
                  release?.();
                } catch {
                  /* a collapsed declaration already disposed this entry */
                }
              }
            };
          }),
        'dsh-flowus: tool views',
      );
      // The composer page-scope chip lives in the conversation's compact
      // input-left slot. `slots.inject` waits for the conversation plugin to
      // declare it; the injected callback owns this entry's lifetime.
      ctx.effect(
        () =>
          ctx.slots.inject('conversation.input.left', () =>
            ctx.slots.register(
              {
                name: 'conversation.input.left',
                id: 'flowus-scope',
                locale: NS,
              },
              FlowusScopePicker,
            ),
          ),
        'dsh-flowus: page scope picker',
      );
    }

    exports.apply = apply;
    exports.inject = inject;
    // Exported for this repository's tests: the bundle is served as-is, so its
    // pure projections cannot be imported from a separate module.
    exports.__internals = {
      NS,
      API_PREFIX,
      LOGIN_POLL_MS,
      en,
      zh,
      api,
      statusViewModel,
      filterTools,
      timeAgo,
      describeAgo,
      FlowusSettingsPage,
      FLOWUS_TOOL_NAMES,
      FLOWUS_TOOL_KEYS,
      FlowusToolRow,
      FlowusScopePicker,
      toolRowModel,
      normalizeMeta,
      toolActionLabel,
    };
    return module.exports;
  },
});
