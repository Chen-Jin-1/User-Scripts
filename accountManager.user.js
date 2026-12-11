// ==UserScript==
// @name              账号管理器
// @namespace         cj-auto-check-in
// @version           1.3.0
// @description       快捷切换 CCW 账号
// @author            Chen-Jin
// @match             https://*.ccw.site/*
// @match             https://us.chen-jin.dpdns.org/settings/accountManager
// @match             https://ccw.chen-jin.dpdns.org/*
// @icon              https://www.chen-jin.dpdns.org/Chen-Jin-circle.png
// @downloadURL       https://us.chen-jin.dpdns.org/accountManager.user.js?
// @grant             unsafeWindow
// @grant             GM_registerMenuCommand
// @grant             GM_unregisterMenuCommand
// @grant             GM_setValue
// @grant             GM_getValue
// @grant             GM_xmlhttpRequest
// @grant             GM_cookie
// @connect           sso.ccw.site
// @connect           community-web.ccw.site
// @run-at            document-start
// ==/UserScript==

if (location.hostname === 'us.chen-jin.dpdns.org')
    try {
        return unsafeWindow.accountManager = { GM_getValue, GM_setValue, GM_xmlhttpRequest, GM_cookie };
    } catch {
        throw unsafeWindow.accountManager = { GM_getValue, GM_setValue, GM_xmlhttpRequest };
    }

let accounts = GM_getValue("accounts", {}), menuId = {}, currentId;
const ccwf = (u, body = '{}', credentials = 'include') => fetch(u, {
    method: 'post',
    credentials,
    body,
    headers: { 'content-type': 'application/json' }
}),
    login = (loginKey, password, noCookies = 0) => {
        return ccwf("https://sso.ccw.site/web/auth/login-by-password", JSON.stringify({
            loginKey,
            password,
            clientCode: "STUDY_COMMUNITY",
            extra: JSON.stringify({
                device: GM_getValue("device", "账号管理器创建"),
                browser: GM_getValue("browser", "账号管理器创建")
            })
        }), noCookies ? 'omit' : 'include');
    },
    loginByToken = token => new Promise((resolve) => {
        GM_cookie.set({
            url: 'https://www.ccw.site',
            name: 'token',
            value: token,
            domain: '.ccw.site',
            path: '/',
            httpOnly: true,
            expirationDate: Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60,
        }, result => resolve(!result?.message?.includes('HTTP-only')));
    }),
    soc = () => ccwf("https://community-web.ccw.site/students/self/detail")
        .then(r => r.json())
        .then(d => d.msg ? alert('登录失败\n' + d.msg) : document.cookie = `cookie-user-id=${d.body.oid};path=/;domain=.ccw.site;max-age=15552000`),
    reload = location.reload.bind(location), r = id => {
        if (menuId[id]) GM_unregisterMenuCommand(menuId[id]);
        const account = accounts[id], text = `${currentId === id ? "[当前] " : ""}${account.name} (${id})`;
        menuId[id] = GM_registerMenuCommand(text, () =>
            account.token
                ? loginByToken(account.token).then(r => r
                    ? soc().then(r => r && reload())
                    : confirm("Http Only Cookie 读写未授权，查看教程？") && open("https://d.chen-jin.dpdns.org/enableHttpOnly"))
                : menuId[id] = login(id, account.pwd)
                    .then(r => r.json())
                    .then(d => d.body
                        ? ccwf("https://community-web.ccw.site/notification/v3/page", '{group:"SYSTEM"}')
                            .then(r => r.json())
                            .then(({ body }) => {
                                ccwf("https://community-web.ccw.site/notification/v3/mark_read", JSON.stringify({
                                    group: "SYSTEM",
                                    readToken: body.readToken,
                                    ids: [body.items[0]?.id]
                                }));
                                document.cookie = `cookie-user-id=${d.body.accountObjectId};path=/;domain=.ccw.site;max-age=15552000`;
                                reload();
                            })
                        : alert(d.msg))
        );
    }
function refreshMenu() {
    for (const id in menuId) GM_unregisterMenuCommand(menuId[id]);
    menuId = {};
    accounts = GM_getValue("accounts", {});
    for (const id in accounts) r(id);
    if (currentId && accounts[currentId]) r(currentId);
    menuId.s = GM_registerMenuCommand("⚙️ 打开设置", () => open("https://us.chen-jin.dpdns.org/settings/accountManager", "_blank"));
    menuId.r = GM_registerMenuCommand("🔄 刷新菜单", refreshMenu);
    GM_cookie.list({
        url: 'https://www.ccw.site',
        name: 'token',
    }, x => x?.length && (menuId.rr = GM_registerMenuCommand("👤 恢复登录", () => soc().then(reload))));
}

if (location.hostname === 'ccw.chen-jin.dpdns.org') {
    const hasCookie = typeof GM_cookie !== 'undefined' && typeof GM_cookie.set === 'function';
    const hasXhr = typeof GM_xmlhttpRequest === 'function';
    const unsupported = { ok: false, msg: '当前脚本管理器不支持 GM_cookie / GM_xmlhttpRequest，无法完成登录。' };

    const COMMUNITY = 'https://community-web.ccw.site';

    const getToken = () => new Promise(resolve => {
        GM_cookie.list({ url: 'https://www.ccw.site', name: 'token' }, list => {
            resolve(list?.[0]?.value || null);
        });
    });

    const rewriteToken = token => new Promise(resolve => {
        GM_cookie.set({
            url: 'https://www.ccw.site',
            name: 'token',
            value: token,
            domain: '.ccw.site',
            path: '/',
            httpOnly: true,
            secure: true,
            sameSite: 'no_restriction',
            expirationDate: Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60,
        }, r => resolve(!r?.message?.includes('HTTP-only')));
    });

    const selfDetailLite = () => ccwf(`${COMMUNITY}/students/self/detail`)
        .then(r => r.json());

    const finishLogin = async () => {
        const token = await getToken();
        if (!token) return { ok: false, msg: '未获取到 token' };
        const ok = await rewriteToken(token);
        if (!ok) return { ok: false, msg: 'Http Only Cookie 读写未授权，请查看授权教程' };
        const d = await selfDetailLite().catch(() => null);
        if (!d?.body?.oid) return { ok: false, msg: d?.msg || '登录态校验失败' };
        return { ok: true, oid: d.body.oid, name: d.body.name, studentNumber: d.body.studentNumber };
    };

    const loginByPwdLite = (loginKey, password) => new Promise((resolve, reject) => {
        GM_xmlhttpRequest({
            url: 'https://sso.ccw.site/web/auth/login-by-password',
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            data: JSON.stringify({
                loginKey, password,
                clientCode: 'STUDY_COMMUNITY',
                extra: JSON.stringify({
                    device: GM_getValue('device', '账号管理器'),
                    browser: navigator.userAgent,
                }),
            }),
            withCredentials: true,
            onload: r => {
                const d = JSON.parse(r.responseText);
                if (!d.body?.accountObjectId) return reject(new Error(d.msg || '登录失败'));
                resolve();
            },
            onerror: reject,
            ontimeout: reject,
        });
    });

    unsafeWindow.accountManager = {
        listAccounts: () => Object.entries(GM_getValue('accounts', {}))
            .map(([id, a]) => ({ id, name: a.name })),
        loginAs: async (id) => {
            const acc = GM_getValue('accounts', {})[id];
            if (!acc) return { ok: false, msg: '账号不存在' };
            try {
                if (acc.token) {
                    const ok = await rewriteToken(acc.token);
                    if (!ok) return { ok: false, msg: 'Http Only Cookie 读写未授权，请查看授权教程' };
                    const d = await selfDetailLite().catch(() => null);
                    if (!d?.body?.oid) return { ok: false, msg: d?.msg || '登录态校验失败' };
                    return { ok: true, oid: d.body.oid, name: d.body.name, studentNumber: d.body.studentNumber };
                }
                if (!acc.pwd) return { ok: false, msg: '该账号没有可用的凭证' };
                await loginByPwdLite(id, acc.pwd);
                return await finishLogin();
            } catch (e) {
                return { ok: false, msg: e?.message || '登录失败' };
            }
        },
        loginWithPassword: async (loginKey, password) => {
            try {
                await loginByPwdLite(loginKey, password);
                return await finishLogin();
            } catch (e) {
                return { ok: false, msg: e?.message || '登录失败' };
            }
        },
        addAccount: (id, { name, token, pwd } = {}) => {
            const list = GM_getValue('accounts', {});
            list[id] = { name: name || id, ...(token ? { token } : {}), ...(pwd ? { pwd } : {}) };
            GM_setValue('accounts', list);
            return true;
        },
    };
    return;
}

refreshMenu();
if (document.cookie.includes("cookie-user-id")) {
    const _open = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function(m, u, a) {
        if (u === "https://community-web.ccw.site/students/self/detail") this.addEventListener("load", () => {
            let json = JSON.parse(this.response).body;
            if (json) {
                currentId = json.studentNumber;
                if (menuId[currentId]) GM_unregisterMenuCommand(menuId[currentId]);
                if (accounts.hasOwnProperty(currentId)) {
                    r(currentId);
                    if (accounts[currentId].name !== json.name) {
                        accounts[currentId].name = json.name;
                        GM_setValue("accounts", accounts);
                    }
                }
            };
        });
        return _open.call(this, m, u, a);
    }
}