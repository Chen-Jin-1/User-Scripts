// ==UserScript==
// @name              LiteCCW 增强
// @namespace         liteccw-enhancer
// @version           0.1.0
// @description       LiteCCW 登录桥接与 iframe 增强
// @author            Chen-Jin
// @match             https://ccw.chen-jin.dpdns.org/*
// @match             http://127.0.0.1/*
// @icon              https://ccw.chen-jin.dpdns.org/assets/favicon.svg
// @grant             GM_cookie
// @grant             GM_xmlhttpRequest
// @grant             unsafeWindow
// @connect           sso.ccw.site
// @connect           community-web.ccw.site
// @run-at            document-start
// ==/UserScript==

(function () {
    'use strict';

    const SSO = 'https://sso.ccw.site';
    const COMMUNITY = 'https://community-web.ccw.site';
    const DEVICE = 'LiteCCW';

    const gmFetch = (url, { method = 'GET', headers = {}, data, withCookies = true } = {}) =>
        new Promise((resolve, reject) => {
            GM_xmlhttpRequest({
                url, method, headers, data,
                anonymous: !withCookies,
                withCredentials: withCookies,
                onload: resolve,
                onerror: reject,
                ontimeout: reject,
            });
        });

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
        }, r => {
            if (r?.message?.includes('HTTP-only')) {
                GM_cookie.set({
                    url: 'https://www.ccw.site',
                    name: 'token',
                    value: token,
                    domain: '.ccw.site',
                    path: '/',
                    secure: true,
                    sameSite: 'no_restriction',
                    expirationDate: Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60,
                }, r2 => resolve(!r2?.message));
            } else {
                resolve(!r?.message);
            }
        });
    });

    const selfDetail = async () => {
        const r = await gmFetch(`${COMMUNITY}/students/self/detail`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            data: '{}',
        });
        const d = JSON.parse(r.responseText);
        if (d?.body?.oid) return d.body;
        throw new Error(d?.msg || '登录态校验失败');
    };

    const finishLogin = async ({ addToList } = {}) => {
        const token = await getToken();
        if (!token) return { ok: false, msg: '未获取到 token' };
        const ok = await rewriteToken(token);
        if (!ok) return { ok: false, msg: 'Http Only Cookie 读写未授权，请查看授权教程' };
        const me = await selfDetail();
        if (addToList && unsafeWindow.accountManager?.addAccount) {
            unsafeWindow.accountManager.addAccount(me.oid, { name: me.name, token });
        }
        return { ok: true, oid: me.oid, studentNumber: me.studentNumber, name: me.name };
    };

    const loginWithPassword = async (loginKey, password, opts = {}) => {
        try {
            const r = await gmFetch(`${SSO}/web/auth/login-by-password`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                data: JSON.stringify({
                    loginKey, password,
                    clientCode: 'STUDY_COMMUNITY',
                    extra: JSON.stringify({ device: DEVICE, browser: navigator.userAgent }),
                }),
            });
            const d = JSON.parse(r.responseText);
            if (!d.body?.accountObjectId) return { ok: false, msg: d.msg || '登录失败' };
            return await finishLogin(opts);
        } catch (e) {
            return { ok: false, msg: e.message };
        }
    };

    const loginWithToken = async (token, opts = {}) => {
        try {
            const ok = await rewriteToken(token);
            if (!ok) return { ok: false, msg: 'Http Only Cookie 读写未授权，请查看授权教程' };
            const me = await selfDetail();
            if (opts.addToList && unsafeWindow.accountManager?.addAccount) {
                unsafeWindow.accountManager.addAccount(me.oid, { name: me.name, token });
            }
            return { ok: true, oid: me.oid, studentNumber: me.studentNumber, name: me.name };
        } catch (e) {
            return { ok: false, msg: e.message };
        }
    };

    const loginWithSms = async () => ({ ok: false, msg: '手机验证码登录尚未接入' });

    unsafeWindow.liteccwEnhancer = {
        loginWithPassword,
        loginWithToken,
        loginWithSms,
        isReady: true,
    };
})();