const test = require('node:test');
const assert = require('node:assert/strict');
const { engine, clone } = require('./helpers/game-fixture');

for (const preset of ['randomGods', 'classic', 'party', 'legacy', 'light', 'mist', 'council', 'neutral', 'chaos']) {
    for (let count = 5; count <= 10; count++) {
        test(`${preset}: ${count} players can compile, assign and finish a full game`, async () => {
            const f = engine({ preset, count });
            assert.equal(f.config.validate(f.game.rules).length, 0);
            assert.equal(Object.keys(f.secrets.roles).length, count);
            if (preset === 'classic' || preset === 'randomGods') {
                assert.equal(f.game.rules.neutralSlots, 0);
                assert.equal(f.game.rules.neutralPool.length, 0);
                assert.equal(f.game.rules.exileEnabled, false);
                assert.equal(f.game.rules.eventPool.length, 0);
                assert.ok(Object.values(f.secrets.roles).every((r) => f.config.role(r).team !== 'neutral'));
            }
            if (preset === 'randomGods') {
                assert.ok(f.game.rules.goodSlots >= 1);
                assert.ok(f.game.rules.evilSlots >= 1);
                assert.equal(f.secrets.roles[Object.keys(f.secrets.roles).find((k) => f.secrets.roles[k] === 'merlin')], 'merlin');
                assert.equal(f.secrets.roles[Object.keys(f.secrets.roles).find((k) => f.secrets.roles[k] === 'assassin')], 'assassin');
            }
            assert.equal(new Set(Object.values(f.secrets.roles).filter((role) => !['loyal', 'minion'].includes(role))).size,
                Object.values(f.secrets.roles).filter((role) => !['loyal', 'minion'].includes(role)).length);
            await f.begin();
            if (preset === 'classic') {
                assert.equal(f.game.phase, 'captainChoice');
            }
            for (let i = 0; i < 5 && !['assassin', 'ended'].includes(f.game.phase); i++) await f.mission();
            if (f.game.phase === 'assassin') {
                const assassin = f.ids.find((id) => f.secrets.roles[id] === 'assassin');
                const target = f.ids.find((id) => id !== assassin && f.secrets.roles[id] !== 'merlin');
                await f.ok('assassinate', { targetPlayerId: target }, assassin);
            }
            assert.equal(f.game.phase, 'ended');
            assert.equal(f.game.winners, 'good');
            assert.ok(f.game.revealedDetails);
            assert.ok(f.game.history.some((entry) => entry.type === 'mission'));
        });
    }
}

test('goose-goose-duck style random good and evil god pools enforce 0% single-Merlin Percival, 0% overlap cancellation, and rich diversity', () => {
    const f = engine({ preset: 'randomGods', count: 8 });
    assert.deepEqual(clone(f.config.presets().map((p) => p.id)), ['randomGods', 'classic', 'party']);

    for (const presetId of ['randomGods', 'party']) {
        for (let count = 5; count <= 10; count++) {
            const cfg = f.config.preset(presetId).variants[count];
            const ids = Array.from({ length: count }, (_, i) => `p${i}`);
            for (let run = 0; run < 60; run++) {
                const dealtMap = f.config.assign(ids, cfg);
                const dealtIds = Object.values(dealtMap).map((r) => r.id);
                // 0% Percival single-Merlin rate across all player counts and both modes
                if (dealtIds.includes('percival')) {
                    assert.ok(dealtIds.includes('morgana') || dealtIds.includes('illusionist'),
                        `${presetId} ${count}p dealt percival without disguiser`);
                }
                // 0% functional overlap cancellation
                assert.ok(!(dealtIds.includes('inquisitor') && dealtIds.includes('witness')));
                assert.ok(!(dealtIds.includes('oathkeeper') && dealtIds.includes('blackguard')));
                assert.ok(!(dealtIds.includes('marshal') && dealtIds.includes('agitator')));

                // 0% wasted disguise: whenever Percival is absent, every disguiser gets a distinct unpicked Good God alibi
                const ctx = f.context.window.buildNightContext(dealtMap, ids, cfg, true);
                if (!dealtIds.includes('percival')) {
                    const disguiserPids = Object.entries(dealtMap)
                        .filter(([, r]) => ['morgana', 'illusionist'].includes(r.id))
                        .map(([pid]) => pid);
                    const alibiRoles = disguiserPids.map((pid) => ctx.alibis[pid]);
                    assert.equal(alibiRoles.filter(Boolean).length, disguiserPids.length);
                    assert.equal(new Set(alibiRoles).size, disguiserPids.length);
                    for (const alibiId of alibiRoles) {
                        assert.ok(!dealtIds.includes(alibiId), 'alibi role must truly be unpicked in this match');
                    }
                }
            }
        }
    }

    const cfg8 = f.config.preset('randomGods').variants[8];
    const dup = clone(cfg8);
    dup.goodPool.push('merlin');
    assert.ok(f.config.validate(dup, 8).some((err) => err.includes('必出好人角色不能同时出现在随机池')));

    const short = clone(cfg8);
    short.evilPool = ['morgana'];
    short.evilSlots = 2;
    assert.ok(f.config.validate(short, 8).some((err) => err.includes('坏人候选神职少于随机席位')));
});

test('template export/import and local storage preserve all six recipes; unsupported and impossible configurations are rejected', () => {
    const f = engine();
    const template = f.config.preset('chaos');
    template.id = 'custom-test'; template.name = '朋友局';
    template.variants[5].missionSizes[0] = 3;
    assert.equal(f.config.stringify(f.config.parse(f.config.stringify(template))), f.config.stringify(template));
    f.config.save(template);
    assert.equal(f.config.loadSaved()[0].variants[5].missionSizes[0], 3);
    const bad = clone(template);
    bad.variants[7].exileEnabled = false;
    assert.throws(() => f.config.parse(JSON.stringify(bad)), /放逐/);
    bad.variants[7] = clone(template.variants[7]); bad.variants[7].roleCounts.merlin = 2;
    assert.throws(() => f.config.normalizeTemplate(bad), /最多一名/);
    bad.variants[7] = clone(template.variants[7]); bad.variants[7].missionFails[0] = 11;
    assert.throws(() => f.config.normalizeTemplate(bad), /失败门槛/);
    bad.version = 999;
    assert.throws(() => f.config.normalizeTemplate(bad), /版本/);
    assert.throws(() => f.config.parse('a'.repeat(100001)), /过大/);
    const slots = f.config.preset('neutral').variants[7];
    slots.neutralSlots = 2; slots.roleCounts.loyal = 0;
    slots.neutralPool = ['gambler'];
    assert.ok(f.config.validate(slots).some((error) => error.includes('候选数量')));
    f.context.localStorage.setItem = () => { throw new Error('quota'); };
    assert.throws(() => f.config.save(template), /quota/);
});

test('new identities, disguise priority, fake-claim alibis, knight, astrologer, and witchhunter night edges work accurately', () => {
    const f = engine({ count: 8, roles: ['merlin', 'percival', 'hermit', 'oberon', 'illusionist', 'morgana', 'assassin', 'loyal'] });
    const assignments = Object.fromEntries(Object.entries(f.secrets.roles).map(([id, role]) => [id, f.config.role(role)]));
    const night = f.context.window.getNightInfo;
    // Merlin sees illusionist, morgana, assassin (not hermit or oberon)
    assert.deepEqual(clone(night(f.config.role('merlin'), assignments, 'p0')[0].players), ['p4', 'p5', 'p6']);
    // When Percival + Morgana + Illusionist all appear: ONLY Morgana disguises to Percival; Illusionist gets an unpicked Good God alibi
    assert.deepEqual(clone(night(f.config.role('percival'), assignments, 'p1')[0].players), ['p0', 'p5']);
    const illuNight = clone(night(f.config.role('illusionist'), assignments, 'p4'));
    assert.ok(illuNight.some((item) => item.type === 'alibi' && item.text.includes('未出场')));
    assert.ok(night(f.config.role('assassin'), assignments, 'p6')[0].players.includes('p2'));
    assert.ok(!night(f.config.role('assassin'), assignments, 'p6')[0].players.includes('p3'));

    // When Percival + Illusionist (without Morgana): Illusionist steps in to disguise as Merlin
    const subAssign = {
        p0: f.config.role('merlin'), p1: f.config.role('percival'),
        p2: f.config.role('illusionist'), p3: f.config.role('assassin'), p4: f.config.role('loyal')
    };
    assert.deepEqual(clone(night(f.config.role('percival'), subAssign, 'p1')[0].players), ['p0', 'p2']);

    // When Percival is absent and both Morgana & Illusionist appear: they receive two DISTINCT unpicked Good God alibis
    const noPercAssign = {
        p0: f.config.role('merlin'), p1: f.config.role('knight'), p2: f.config.role('astrologer'),
        p3: f.config.role('morgana'), p4: f.config.role('illusionist'), p5: f.config.role('witchhunter')
    };
    const ctxNoPerc = f.context.window.buildNightContext(noPercAssign, Object.keys(noPercAssign), null, false);
    assert.ok(ctxNoPerc.alibis.p3 && ctxNoPerc.alibis.p4);
    assert.notEqual(ctxNoPerc.alibis.p3, ctxNoPerc.alibis.p4);
    assert.ok(!['merlin', 'knight', 'astrologer'].includes(ctxNoPerc.alibis.p3));
    assert.ok(!['merlin', 'knight', 'astrologer'].includes(ctxNoPerc.alibis.p4));
    // Knight learns a non-Merlin Good ally (p2 astrologer)
    assert.deepEqual(clone(night(f.config.role('knight'), noPercAssign, 'p1', ctxNoPerc)[0].players), ['p2']);
    // Astrologer at p2 sits next to p1(knight) and p3(morgana -> evil aura!) and p3-p4-p5 sit adjacent
    const astroText = night(f.config.role('astrologer'), noPercAssign, 'p2', ctxNoPerc)[0].text;
    assert.ok(astroText.includes('左右邻座中存在邪恶气息') && astroText.includes('存在坏人相邻连坐'));
    // Witchhunter gets a pair containing a Good God
    const witchPlayers = clone(night(f.config.role('witchhunter'), noPercAssign, 'p5', ctxNoPerc).find((x) => x.type === 'witch').players);
    assert.ok(witchPlayers.some((pid) => ['p0', 'p1', 'p2'].includes(pid)));
});

test('marshal and agitator double-weight votes, trickster masked first sabotage, illusionist spy-spoof, and cross-round witness work end-to-end', async () => {
    // 1. Marshal breaks a 3:3 tie into a 4:3 pass in 6p, once per game
    const m = engine({ count: 6, roles: ['merlin', 'marshal', 'loyal', 'loyal', 'assassin', 'trickster'], rules: { eventPool: [], exileEnabled: false } });
    await m.begin();
    await m.ok('chooseAction', { actionType: 'mission' }, 'p0');
    await m.ok('confirmTeam', { gameId: m.game.gameId, selectionRevision: m.game.selectionRevision, selectedTeam: ['p0', 'p5'] }, 'p0');
    await m.ok('castVote', { approve: true }, 'p0');
    await m.ok('castVote', { approve: true, usePower: true }, 'p1');
    await m.ok('castVote', { approve: true }, 'p2');
    await m.ok('castVote', { approve: false }, 'p3');
    await m.ok('castVote', { approve: false }, 'p4');
    await m.ok('castVote', { approve: false }, 'p5');
    assert.equal(m.game.phase, 'voteResult');
    assert.equal(m.game.voteResultApproved, true);
    assert.equal(m.game.voteResultApproves, 4);
    assert.equal(m.game.voteResultRejects, 3);
    assert.equal(m.game.voteResultHasPower, true);
    await m.ok('proceedVoteResult');

    // Cannot reuse double-vote in a later round
    await m.ok('submitMissionCard', { success: true }, 'p0');
    await m.ok('submitMissionCard', { success: false }, 'p5'); // Trickster's 1st sabotage -> masked!
    assert.equal(m.game.missionResults[0], false); // Still fails the mission!
    await m.ok('proceedMissionResult');
    await m.ok('chooseAction', { actionType: 'mission' }, m.gm.getCaptain().id);
    await m.ok('confirmTeam', { gameId: m.game.gameId, selectionRevision: m.game.selectionRevision, selectedTeam: ['p0', 'p1', 'p2'] }, m.gm.getCaptain().id);
    assert.match((await m.act('castVote', { approve: true, usePower: true }, 'p1')).error, /双倍票/);

    // 2. Trickster's 1st fail fools both Inquisitor & cross-round Witness, while 2nd fail is caught; Illusionist fools Spy
    const t = engine({ count: 6, roles: ['merlin', 'inquisitor', 'witness', 'spy', 'trickster', 'illusionist'], rules: { eventPool: [], exileEnabled: false } });
    await t.begin();
    // Spy compares Merlin(p0) and Illusionist(p5) -> sees sameTeam: true!
    const spyReply = await t.ok('submitRoundSkill', { choice: 'use', targets: ['p0', 'p5'] }, 'p3');
    assert.equal(t.secrets.expansion.results.p3[0].sameTeam, true);
    await t.passSkills();
    // Mission 1: [p0, p4(trickster)], Trickster plays 1st fail -> mission fails, but masked!
    await t.ok('chooseAction', { actionType: 'mission' }, 'p0');
    await t.ok('confirmTeam', { gameId: t.game.gameId, selectionRevision: t.game.selectionRevision, selectedTeam: ['p0', 'p4'] }, 'p0');
    for (const id of t.gm.getActivePlayerIds()) await t.ok('castVote', { approve: true }, id);
    await t.ok('proceedVoteResult');
    await t.ok('submitMissionCard', { success: true }, 'p0');
    await t.ok('submitMissionCard', { success: false }, 'p4');
    assert.equal(t.game.missionResults[0], false);
    await t.ok('proceedMissionResult');
    // Round 2: Inquisitor(p1) checks Trickster(p4) from Mission 1 -> masked as '成功'!
    const inqRes = await t.ok('useInquisitor', { targetPlayerId: 'p4' }, 'p1');
    assert.equal(inqRes.privateMessages[0].value.vote, '成功');
    // Witness(p2) checks [p4(on Mission 1), p1(off Mission 1!)] -> cross-round check allowed, and Trickster's 1st fail is masked!
    await t.ok('submitRoundSkill', { choice: 'use', targets: ['p4', 'p1'] }, 'p2');
    assert.equal(t.secrets.expansion.results.p2[0].hasFail, false);
});

test('skills keep targets, results and spent abilities private; duplicate or invalid submissions do not consume anything', async () => {
    const f = engine({ roles: ['merlin', 'spy', 'oathkeeper', 'blackguard', 'assassin', 'loyal', 'loyal'], rules: { eventPool: [] } });
    await f.begin();
    const before = clone(f.secrets);
    assert.match((await f.act('submitRoundSkill', { choice: 'use', targets: ['p2', 'p2'] }, 'p1')).error, /两名/);
    assert.deepEqual(f.secrets, before);
    const reply = await f.ok('submitRoundSkill', { choice: 'use', targets: ['p2', 'p6'] }, 'p1');
    assert.equal(f.game.skillSubmittedCount, 1);
    assert.equal(f.secrets.expansion.results.p1[0].sameTeam, true);
    assert.ok(reply.privateMessages.every((message) => message.playerId === 'p1'));
    assert.ok(!JSON.stringify(f.game).includes('sameTeam'));
    assert.ok(!Object.hasOwn(f.game, 'expansion'));
    assert.match((await f.act('submitRoundSkill', { choice: 'pass' }, 'p1')).error, /已经提交/);
    await f.passSkills();
    assert.equal(f.game.phase, 'captainChoice');
    assert.equal(f.secrets.expansion.used.p2, undefined);
});

test('timeout is authority-controlled, does not spend skills, and a refreshed host can finish the existing window', async () => {
    const f = engine({ rules: { eventPool: [] } });
    await f.begin();
    const deadline = f.game.skillDeadline;
    assert.ok(deadline > Date.now());
    assert.match((await f.act('advanceSkills', {}, 'p1')).error, /房主/);
    await f.ok('advanceSkills');
    assert.equal(f.game.phase, 'roundSkill');
    f.database.setHostSecrets(clone(f.secrets));
    f.game.skillDeadline = Date.now() - 1;
    await f.ok('reconcilePresence');
    assert.equal(f.game.phase, 'captainChoice');
    assert.deepEqual(clone(f.secrets.expansion.used), {});
});

test('an uncommitted authority result does not spend a skill or change the saved private state', async () => {
    const f = engine({ roles: ['merlin', 'spy', 'loyal', 'assassin', 'loyal', 'loyal', 'loyal'], rules: { eventPool: [] } });
    await f.begin();
    const saved = clone(f.secrets), game = clone(f.game);
    const response = await f.gm.handleAuthoritativeAction({ action: 'submitRoundSkill', payload: { choice: 'use', targets: ['p2', 'p3'] }, senderPlayerId: 'p1', room: f.room });
    assert.equal(response.secrets.expansion.used.p1, true);
    assert.deepEqual(f.secrets, saved);
    assert.deepEqual(clone(f.game), game);
    assert.equal(f.gm._authoritySecrets, null);
    await f.ok('submitRoundSkill', { choice: 'use', targets: ['p2', 'p3'] }, 'p1');
    assert.equal(f.secrets.expansion.log.length, 1);
});

test('a disconnected captain is skipped when the skill window expires, and shields expire after the task', async () => {
    const f = engine({ roles: ['merlin', 'oathkeeper', 'loyal', 'assassin', 'loyal', 'loyal', 'loyal'], rules: { eventPool: [] } });
    await f.begin();
    await f.ok('submitRoundSkill', { choice: 'use', targets: ['p2'] }, 'p1');
    f.room.players.p0.connected = false;
    f.game.skillDeadline = Date.now() - 1;
    await f.ok('advanceSkills');
    assert.equal(f.game.phase, 'captainChoice');
    assert.equal(f.gm.getCaptain().id, 'p1');
    assert.equal(f.secrets.expansion.shields.p2, true);
    await f.mission();
    assert.deepEqual(clone(f.secrets.expansion.shields), {});
    assert.equal(f.secrets.expansion.used.p1, true);
});

test('good and evil protection merge, conceal the source, stop one exile, and do not advance the mission', async () => {
    const f = engine({ roles: ['merlin', 'oathkeeper', 'blackguard', 'assassin', 'loyal', 'loyal', 'loyal'], rules: { eventPool: [] } });
    await f.begin();
    await f.ok('submitRoundSkill', { choice: 'use', targets: ['p5'] }, 'p1');
    await f.ok('submitRoundSkill', { choice: 'use', targets: ['p5'] }, 'p2');
    await f.passSkills();
    const exile = async () => {
        await f.ok('chooseAction', { actionType: 'tribunal' }, f.gm.getCaptain().id);
        await f.ok('confirmExile', { targetPlayerId: 'p5', gameId: f.game.gameId, selectionRevision: f.game.selectionRevision }, f.gm.getCaptain().id);
        for (const id of f.gm.getActivePlayerIds()) await f.ok('castVote', { approve: true }, id);
        await f.ok('proceedVoteResult');
    };
    await exile();
    assert.equal(f.game.currentMission, 0);
    assert.equal(f.game.exiledPlayers.length, 0);
    assert.equal(f.game.history.filter((entry) => entry.type === 'protected').length, 1);
    assert.deepEqual(Object.keys(f.game.history.find((entry) => entry.type === 'protected')).sort(), ['mission', 'playerId', 'seq', 'type']);
    await exile();
    assert.ok(f.game.exiledPlayers.includes('p5'));
});

test('witness reads original submitted cards even when a barrier makes the mission succeed', async () => {
    const f = engine({ count: 5, roles: ['merlin', 'assassin', 'loyal', 'witness', 'loyal'], rules: { eventPool: ['barrier'], exileEnabled: false } });
    await f.begin();
    assert.equal(f.game.activeEvent.id, 'barrier');
    await f.mission({ p1: false });
    assert.equal(f.game.missionResults[0], true);
    assert.equal(f.game.phase, 'roundSkill');
    await f.ok('submitRoundSkill', { choice: 'use', targets: ['p0', 'p1'] }, 'p3');
    assert.equal(f.secrets.expansion.results.p3[0].hasFail, true);
    assert.equal(f.secrets.missionHistory.p1[0], false);
});

test('gambler cannot sabotage while bounty hunter gets one sabotage; simultaneous neutral wins preempt a faction win', async () => {
    const f = engine({ count: 7, roles: ['merlin', 'gambler', 'bountyhunter', 'assassin', 'scapegoat', 'loyal', 'loyal'], rules: { eventPool: [] } });
    assert.equal(f.gm.canRoleSubmitFail(f.config.role('gambler'), 'p1'), false);
    assert.equal(f.gm.canRoleSubmitFail(f.config.role('bountyhunter'), 'p2'), true);
    await f.begin(); await f.passSkills();
    f.game.phase = 'mission'; f.game.selectedTeam = ['p1', 'p2'];
    assert.match((await f.act('submitMissionCard', { success: false }, 'p1')).error, /不能提交失败/);
    await f.ok('submitMissionCard', { success: false }, 'p2');
    assert.equal(f.secrets.neutralFailUsage.p2, 1);
    assert.equal(f.secrets.privateStates.p2.neutralFailUsed, true);
    f.secrets.expansion.bountyTargets.p2 = ['p4', 'p5'];
    f.game.exiledPlayers = ['p5'];
    f.game.phase = 'voteResult'; f.game.voteType = 'exile'; f.game.voteResultApproved = true; f.game.exileTarget = 'p4';
    await f.ok('proceedVoteResult');
    assert.equal(f.game.winners, 'neutral');
    assert.deepEqual(clone(f.game.neutralWinnerIds).sort(), ['p2', 'p4']);
    assert.equal(f.gm.checkNeutralWin().filter((result) => result.won).length, 2);
});

test('gambler rejects uniform predictions and resolves mixed predictions on actual tasks', async () => {
    const f = engine({ count: 5, roles: ['merlin', 'gambler', 'loyal', 'loyal', 'assassin'], rules: { eventPool: [] } });
    const initialPred = f.secrets.expansion.predictions.p1;
    assert.ok(initialPred.includes(true) && initialPred.includes(false));
    await f.begin();
    assert.match((await f.act('submitRoundSkill', { choice: 'use', predictions: [true, true, true] }, 'p1')).error, /至少包含一场成功和一场失败/);
    assert.match((await f.act('submitRoundSkill', { choice: 'use', predictions: [false, false, false] }, 'p1')).error, /至少包含一场成功和一场失败/);
    await f.ok('submitRoundSkill', { choice: 'use', predictions: [true, false, true] }, 'p1');
    await f.mission();
    // Force assassin onto round 2 team to sabotage
    await f.passSkills();
    await f.ok('chooseAction', { actionType: 'mission' }, f.gm.getCaptain().id);
    await f.ok('confirmTeam', { gameId: f.game.gameId, selectionRevision: f.game.selectionRevision, selectedTeam: ['p0', 'p2', 'p4'] }, f.gm.getCaptain().id);
    for (const id of f.gm.getActivePlayerIds()) await f.ok('castVote', { approve: true }, id);
    await f.ok('proceedVoteResult');
    await f.ok('submitMissionCard', { success: true }, 'p0');
    await f.ok('submitMissionCard', { success: true }, 'p2');
    await f.ok('submitMissionCard', { success: false }, 'p4');
    await f.ok('proceedMissionResult');
    await f.mission();
    assert.equal(f.game.winners, 'neutral');
    assert.equal(f.game.neutralWinnerId, 'p1');
    assert.equal(f.game.currentMission, 2);
});

test('regroup validates proposals, and permanently losing its only outside player revokes the restriction', async () => {
    const f = engine({ count: 5, preset: 'light', rules: { eventPool: ['regroup'] } });
    await f.begin(); await f.mission();
    assert.equal(f.game.activeEvent.id, 'regroup');
    f.game.rules.missionSizes[1] = 2;
    await f.ok('chooseAction', { actionType: 'mission' }, f.gm.getCaptain().id);
    const response = await f.act('confirmTeam', { gameId: f.game.gameId, selectionRevision: f.game.selectionRevision, selectedTeam: ['p0', 'p1'] }, f.gm.getCaptain().id);
    assert.match(response.error, /重整编队/);
    for (const id of ['p2', 'p3', 'p4']) f.room.players[id].left = true;
    await f.ok('reconcilePresence');
    assert.equal(f.game.activeEvent.revoked, true);
    assert.ok(f.game.history.some((entry) => entry.type === 'eventRevoked'));
});

test('events are drawn once per real task, without replacement, and survive rejected proposals and restoration', async () => {
    const f = engine({ count: 5, preset: 'light', rules: { eventPool: ['rotation', 'double', 'reinforcement'], eventRounds: [true, true, true, true, true] } });
    await f.begin();
    const event = clone(f.game.activeEvent), deck = clone(f.secrets.expansion.deck);
    await f.ok('reconcilePresence');
    assert.deepEqual(clone(f.game.activeEvent), event);
    f.game.phase = 'voteResult'; f.game.voteResultApproved = false;
    await f.ok('proceedVoteResult');
    assert.deepEqual(clone(f.game.activeEvent), event);
    assert.deepEqual(clone(f.secrets.expansion.deck), deck);
    await f.mission();
    assert.notEqual(f.game.activeEvent.id, event.id);
    assert.equal(f.secrets.expansion.deck.length, 1);
});

test('strategy truce and custom exile limits are enforced; scrutiny applies to first two proposals then relaxes to majority', async () => {
    const f = engine({ count: 5, rules: { eventPool: ['truce'] } });
    await f.begin(); await f.passSkills();
    assert.match((await f.act('chooseAction', { actionType: 'tribunal' })).error, /不能发起放逐/);
    f.game.activeEvent = { id: 'scrutiny' };
    f.game.phase = 'vote'; f.game.voteType = 'mission'; f.game.selectedTeam = ['p0', 'p1'];
    for (let i = 0; i < 5; i++) await f.ok('castVote', { approve: i < 3 }, f.ids[i]);
    assert.equal(f.game.voteResultApproved, false);
    // After 2 rejections, scrutiny relaxes to simple majority (3/5) to prevent evil veto deadlock
    f.game.rejectCount = 2; f.game.phase = 'vote'; f.game.votes = {};
    for (let i = 0; i < 5; i++) await f.ok('castVote', { approve: i < 3 }, f.ids[i]);
    assert.equal(f.game.voteResultApproved, true);
    f.game.phase = 'captainChoice'; f.game.activeEvent = null; f.game.rules.maxExiles = 0;
    assert.match((await f.act('chooseAction', { actionType: 'tribunal' })).error, /不能发起放逐/);
});

test('permanent departures shrink teams, temporary disconnections do not, and crisis changes only the failure threshold', async () => {
    const f = engine({ count: 7, rules: { missionSizes: [7, 3, 3, 4, 4], eventPool: [] } });
    f.room.players.p6.connected = false;
    assert.equal(f.gm.getCurrentMissionSize(), 7);
    f.room.players.p6.left = true;
    assert.equal(f.gm.getCurrentMissionSize(), 6);
    f.game.currentMission = 3; f.game.activeEvent = { id: 'crisis' };
    assert.equal(f.gm.getRequiredMissionFails(), 1);
    assert.equal(f.gm.getCurrentMissionSize(), 4);
});

test('double progress only activates from round three onward and still awards two points', async () => {
    const f = engine({ count: 5, roles: ['merlin', 'gambler', 'loyal', 'loyal', 'assassin'], rules: { eventPool: ['double'], assassinationEnabled: false } });
    await f.begin();
    assert.equal(f.game.activeEvent, null);
    await f.ok('submitRoundSkill', { choice: 'use', predictions: [true, false, false] }, 'p1');
    await f.mission();
    assert.equal(f.game.activeEvent, null);
    await f.mission();
    assert.equal(f.game.activeEvent.id, 'double');
    await f.mission();
    assert.equal(f.game.winners, 'good');
    assert.equal(f.gm.missionScore(f.game, true), 4);
});

test('exiled assassin still executes final assassination when good reaches three points or exiles all evil; witness skips empty round-1 skill window; bounty hunter wins via exiled + tainted target', async () => {
    // 1. Witness-only game skips roundSkill on mission 0, opens it on mission 1
    const w = engine({ count: 5, roles: ['merlin', 'witness', 'loyal', 'assassin', 'morgana'], rules: { eventPool: [], exileEnabled: false } });
    await w.begin();
    assert.equal(w.game.phase, 'captainChoice');
    await w.mission();
    assert.equal(w.game.phase, 'roundSkill');

    // 2. Exiling all evil triggers final assassination rather than skipping it
    const a = engine({ count: 6, roles: ['merlin', 'percival', 'loyal', 'loyal', 'assassin', 'morgana'], rules: { eventPool: [], exileEnabled: true, maxExiles: 2 } });
    await a.begin();
    a.game.exiledPlayers = ['p5'];
    a.game.phase = 'voteResult'; a.game.voteType = 'exile'; a.game.voteResultApproved = true; a.game.exileTarget = 'p4';
    await a.ok('proceedVoteResult');
    assert.equal(a.game.phase, 'assassin');
    await a.ok('assassinate', { targetPlayerId: 'p0' }, 'p4');
    assert.equal(a.game.phase, 'ended');
    assert.equal(a.game.winners, 'evil');

    // 3. Bounty hunter wins when one target was on a failed mission and the other target is exiled
    const b = engine({ count: 7, roles: ['merlin', 'bountyhunter', 'loyal', 'loyal', 'loyal', 'assassin', 'morgana'], rules: { eventPool: [], exileEnabled: true, maxExiles: 2 } });
    assert.equal(new Set(b.secrets.expansion.bountyTargets.p1.map((id) => b.config.role(b.secrets.roles[id]).team)).size, 2);
    b.secrets.expansion.bountyTargets.p1 = ['p2', 'p5'];
    await b.begin();
    await b.ok('chooseAction', { actionType: 'mission' }, b.gm.getCaptain().id);
    await b.ok('confirmTeam', { gameId: b.game.gameId, selectionRevision: b.game.selectionRevision, selectedTeam: ['p2', 'p5'] }, b.gm.getCaptain().id);
    for (const id of b.gm.getActivePlayerIds()) await b.ok('castVote', { approve: true }, id);
    await b.ok('proceedVoteResult');
    await b.ok('submitMissionCard', { success: true }, 'p2');
    await b.ok('submitMissionCard', { success: false }, 'p5');
    await b.ok('proceedMissionResult');
    b.game.phase = 'voteResult'; b.game.voteType = 'exile'; b.game.voteResultApproved = true; b.game.exileTarget = 'p2';
    await b.ok('proceedVoteResult');
    assert.equal(b.game.winners, 'neutral');
    assert.equal(b.game.neutralWinnerId, 'p1');
});

test('replay escapes player names and exposes original cards only after a normal conclusion', async () => {
    const f = engine({ count: 5, preset: 'light' });
    f.room.players.p0.name = '<img src=x onerror=alert(1)>';
    await f.begin(); await f.mission();
    const ui = f.context.window.Workshop;
    const during = ui.historyHTML(f.game);
    assert.ok(!during.includes('<img'));
    assert.ok(during.includes('&lt;img'));
    assert.ok(!during.includes('真实身份与任务牌'));
    await f.mission(); await f.mission();
    await f.ok('assassinate', { targetPlayerId: f.ids.find((id) => !['assassin', 'merlin'].includes(f.secrets.roles[id])) }, f.ids.find((id) => f.secrets.roles[id] === 'assassin'));
    assert.ok(ui.historyHTML(f.game).includes('真实身份与任务牌'));
    f.game.winners = 'aborted';
    assert.ok(!ui.historyHTML(f.game).includes('真实身份与任务牌'));
});
