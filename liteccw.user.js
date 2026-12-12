// ==UserScript==
// @name              LiteCCW 增强
// @namespace         liteccw-enhancer
// @version           0.3.2
// @description       LiteCCW 登录桥接与 iframe 增强
// @author            Chen-Jin
// @match             https://ccw.chen-jin.dpdns.org/*
// @match             https://www.ccw.site/
// @icon              https://ccw.chen-jin.dpdns.org/assets/favicon.svg
// @grant             GM_cookie
// @grant             GM_xmlhttpRequest
// @grant             unsafeWindow
// @connect           sso.ccw.site
// @connect           community-web.ccw.site
// @connect           op-parent-api.xiguacity.cn
// @run-at            document-start
// ==/UserScript==

(function () {
    'use strict';

    const SSO = 'https://sso.ccw.site';
    const COMMUNITY = 'https://community-web.ccw.site';
    const XIGUA = 'https://op-parent-api.xiguacity.cn';
    const DEVICE = 'LiteCCW';

    const hasCookie = typeof GM_cookie !== 'undefined' && typeof GM_cookie.set === 'function' && typeof GM_cookie.list === 'function';
    const unsupported = { ok: false, msg: '当前脚本管理器不支持 GM_cookie，无法完成登录。' };

    // 封装 GM_xmlhttpRequest，默认强制带上 Referer 防止触发 CCW 风控拦截
    const gmFetch = (url, { method = 'GET', headers = {}, data } = {}) =>
        new Promise((resolve, reject) => {
            GM_xmlhttpRequest({
                url, 
                method, 
                headers: { 
                    'Referer': 'https://www.ccw.site/',
                    ...headers 
                },
                data,
                onload: resolve,
                onerror: reject,
                ontimeout: reject,
            });
        });

    const getToken = () => new Promise(resolve => {
        if (!hasCookie) return resolve(null);
        GM_cookie.list({ url: 'https://www.ccw.site', name: 'token' }, list => {
            resolve(list?.[0]?.value || null);
        });
    });

    const rewriteToken = token => new Promise(resolve => {
        if (!hasCookie) return resolve(false);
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

    const selfDetail = async (token = null) => {
        const headers = { 'content-type': 'application/json' };
        if (token) headers['Token'] = token;
        const r = await gmFetch(`${COMMUNITY}/students/self/detail`, {
            method: 'POST',
            headers,
            data: '{}',
        });
        const d = JSON.parse(r.responseText);
        if (d?.body?.oid) return d.body;
        throw new Error(d?.msg || '登录态校验失败');
    };

    // ==================== 滑块验证 ====================

    function detectGapX(bgDataUrl,jigsawDataUrl){return new Promise((resolve,reject)=>{const bgImg=new Image();const jImg=new Image();let loaded=0;function onComplete(){if(++loaded!==2)return;try{const bgCanvas=document.createElement('canvas');const jCanvas=document.createElement('canvas');const bgCtx=bgCanvas.getContext('2d');const jCtx=jCanvas.getContext('2d');bgCanvas.width=bgImg.width;bgCanvas.height=bgImg.height;jCanvas.width=jImg.width;jCanvas.height=jImg.height;bgCtx.drawImage(bgImg,0,0);jCtx.drawImage(jImg,0,0);const bgData=bgCtx.getImageData(0,0,bgCanvas.width,bgCanvas.height).data;const jData=jCtx.getImageData(0,0,jCanvas.width,jCanvas.height).data;const bgW=bgCanvas.width,jW=jCanvas.width,jH=jCanvas.height;const puzzlePixels=[];for(let y=0;y<jH;y+=2){for(let x=0;x<jW;x+=2){const idx=(y*jW+x)*4;if(jData[idx+3]>30){puzzlePixels.push({x,y,r:jData[idx],g:jData[idx+1],b:jData[idx+2]})}}}if(!puzzlePixels.length)throw new Error("拼图提取失败");const searchEnd=bgW-jW;let bestX=0,bestScore=Infinity;for(let x=0;x<=searchEnd;x+=4){let totalDiff=0;for(const p of puzzlePixels){const bgIdx=(p.y*bgW+(x+p.x))*4;totalDiff+=Math.abs(bgData[bgIdx]-p.r)+Math.abs(bgData[bgIdx+1]-p.g)+Math.abs(bgData[bgIdx+2]-p.b)}const avgDiff=totalDiff/puzzlePixels.length;if(avgDiff<bestScore){bestScore=avgDiff;bestX=x}}const fineStart=Math.max(0,bestX-6),fineEnd=Math.min(searchEnd,bestX+6);let fineBest=bestX,fineScore=bestScore;for(let x=fineStart;x<=fineEnd;x++){let totalDiff=0;for(const p of puzzlePixels){const bgIdx=(p.y*bgW+(x+p.x))*4;totalDiff+=Math.abs(bgData[bgIdx]-p.r)+Math.abs(bgData[bgIdx+1]-p.g)+Math.abs(bgData[bgIdx+2]-p.b)}const avgDiff=totalDiff/puzzlePixels.length;if(avgDiff<fineScore){fineScore=avgDiff;fineBest=x}}resolve(fineBest)}catch(err){reject(err)}}bgImg.onload=onComplete;jImg.onload=onComplete;bgImg.src=bgDataUrl;jImg.src=jigsawDataUrl})}

    const sendSmsCode = async (phone) => {
        try {
            const payload = { recipient: phone, countryCode: "86", scene: "loginbyPhone", ruleCode: "ccw_sms" };
            
            // 1. 首次发送尝试
            let r = await gmFetch(`${SSO}/web/auth/assistant/captcha/v2/create`, { method: 'POST', headers: { 'content-type': 'application/json' }, data: JSON.stringify(payload) });
            let d = JSON.parse(r.responseText);
            if (d.body?.sendResult === 1) return { ok: true, msg: '验证码已发送' };

            // 2. 需要滑块验证
            r = await gmFetch(`${XIGUA}/captcha/create`, { method: 'POST', headers: { 'content-type': 'application/json' }, data: JSON.stringify({ type: "BLOCK_PUZZLE" }) });
            d = JSON.parse(r.responseText);
            if (!d.body?.data?.bgImg) return { ok: false, msg: '获取拼图失败' };
            
            const { bgImg, jigsawImg } = d.body.data;
            const captchaToken = d.body.token;

            // 3. 计算缺口 X 坐标
            const x = await detectGapX(bgImg, jigsawImg);
            const y = 5; // 观察到的固定值

            // 模拟人类反应延迟
            await new Promise(r => setTimeout(r, 800 + Math.random() * 800));

            // 4. 提交校验
            const checkRes = await gmFetch(`${XIGUA}/captcha/check`, { method: 'POST', headers: { 'content-type': 'application/json' }, data: JSON.stringify({ data: { x, y }, token: captchaToken }) });
            const checkD = JSON.parse(checkRes.responseText);
            if (!checkD.body?.success) return { ok: false, msg: '滑块验证失败' };

            // 5. 带着校验结果重新请求发送短信
            payload.captcha = { data: { x, y }, token: captchaToken };
            r = await gmFetch(`${SSO}/web/auth/assistant/captcha/v2/create`, { method: 'POST', headers: { 'content-type': 'application/json' }, data: JSON.stringify(payload) });
            d = JSON.parse(r.responseText);
            if (d.body?.sendResult === 1) return { ok: true, msg: '验证码已发送' };
            
            return { ok: false, msg: d.msg || '发送失败' };
        } catch (e) {
            return { ok: false, msg: e.message };
        }
    };

    // ==================== 登录逻辑 ====================

    // 统一的登录完成处理：写 Cookie、自校验、可选加入账号列表
    const finishLogin = async (token, loginKey = null, opts = {}) => {
        if (!hasCookie) return unsupported;
        
        const ok = await rewriteToken(token);
        if (!ok) return { ok: false, msg: 'Http Only Cookie 读写未授权，请查看授权教程：https://d.chen-jin.dpdns.org/enableHttpOnly' };
        
        const me = await selfDetail(token); 
        
        // 如果有 loginKey（说明是密码登录），优先用它作为账号列表 ID；否则用 studentNumber (UID) 兜底
        const accountId = loginKey || me.studentNumber || me.name;
        
        if (opts.addToList && unsafeWindow.accountManager?.addAccount) {
            unsafeWindow.accountManager.addAccount(accountId, { name: me.name, token });
        }
        
        return { ok: true, oid: me.oid, studentNumber: me.studentNumber, name: me.name, token };
    };

    const loginWithPassword = async (loginKey, password, opts = {}) => {
        if (!hasCookie) return unsupported;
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
            
            const token = await getToken();
            if (!token) return { ok: false, msg: '未获取到 token，请检查 HttpOnly Cookie 读取是否授权，授权方法见 https://d.chen-jin.dpdns.org/enableHttpOnly' };
            
            return await finishLogin(token, loginKey, opts);
        } catch (e) {
            return { ok: false, msg: e.message };
        }
    };

    const loginWithToken = async (token, opts = {}) => {
        if (!hasCookie) return unsupported;
        try {
            return await finishLogin(token, null, opts);
        } catch (e) {
            return { ok: false, msg: e.message || 'Token 无效或已过期' };
        }
    };

    const loginWithSms = async (phone, code, opts = {}) => {
        if (!hasCookie) return unsupported;
        try {
            const r = await gmFetch(`${SSO}/web/auth/v3/login/by_phone`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                data: JSON.stringify({
                    phone,
                    clientCode: 'STUDY_COMMUNITY',
                    code,
                    countryCode: '86',
                    ruleCode: 'ccw_sms',
                    scene: 'loginbyPhone',
                    extra: JSON.stringify({ device: DEVICE, browser: navigator.userAgent }),
                }),
            });
            const d = JSON.parse(r.responseText);
            if (!d.body?.accountObjectId) return { ok: false, msg: d.msg || '登录失败' };
            
            const token = await getToken();
            if (!token) return { ok: false, msg: '未获取到 token' };
            
            return await finishLogin(token, null, opts);
        } catch (e) {
            return { ok: false, msg: e.message };
        }
    };

    unsafeWindow.liteccwEnhancer = {
        loginWithPassword,
        loginWithToken,
        loginWithSms,
        sendSmsCode,
        isReady: true,
        capabilities: { cookie: hasCookie },
    };
})();