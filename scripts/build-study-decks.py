#!/usr/bin/env python3
"""Build study-deck JSON from quotes that exist in the repo pubs.

Reads site/data/para-index.json and, when a quote was truncated there,
the cited PDF page. Writes site/data/decks/*.json. Exits nonzero if any
quote cannot be found. Does not copy PDF bytes into the app.
"""
import json, re, subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / 'site'
INDEX = json.loads((SITE / 'data' / 'para-index.json').read_text(encoding='utf-8'))
BY = {(e['p'], e['k']): e for e in INDEX}
PDF = {
    'facman': SITE / 'docs' / 'NFG-FACMAN-July-2026.pdf',
    'jo': SITE / 'docs' / 'JO-7110.65BB.pdf',
}
PAGE_CACHE = {}

def norm(s):
    s = str(s or '').lower()
    s = s.replace('\u2019', "'").replace('\u2018', "'").replace('\u201c', '"').replace('\u201d', '"')
    s = s.replace('\u2212', '-').replace('\u2013', '-').replace('\u2014', '-')
    s = s.replace('\u00a0', ' ')
    s = re.sub(r'\s+', ' ', s)
    return s.strip()

def pub_of(doc):
    d = doc.lower()
    if 'facman' in d or 'nfg' in d:
        return 'facman'
    if '7110' in d or d.startswith('jo'):
        return 'jo'
    raise SystemExit('unknown doc ' + doc)

def page_text(pub, page):
    key = (pub, page)
    if key in PAGE_CACHE:
        return PAGE_CACHE[key]
    pdf = PDF[pub]
    start = max(1, page - 1)
    end = page + 2
    raw = subprocess.check_output(['pdftotext', '-f', str(start), '-l', str(end), '-layout', str(pdf), '-'], text=True, errors='replace')
    PAGE_CACHE[key] = norm(raw)
    return PAGE_CACHE[key]

def quote_ok(doc, pg, hl):
    pub = pub_of(doc)
    blob = ''
    ent = BY.get((pub, pg))
    if ent:
        blob = norm(ent.get('t') or '')
        if norm(hl) in blob:
            return True
        blob = page_text(pub, int(ent['pg']))
    else:
        return False
    return norm(hl) in blob

def src(doc, pg, pa, hl):
    return {'doc': doc, 'pg': pg, 'pa': pa, 'hl': hl}

FAC = 'NFG FACMAN July 2026'
JO = 'JO 7110.65BB'

def Q(i, q, c, a, tag, pos, e, s):
    if len(c) != 4 or not (0 <= a < 4):
        raise SystemExit('bad choices ' + i)
    if len(set(norm(x) for x in c)) != 4:
        raise SystemExit('duplicate choice ' + i)
    return {'id': i, 'q': q, 'c': c, 'a': a, 'tag': tag, 'pos': pos, 'e': e, 'src': s}

def C(i, q, a, tag, pos, s):
    return {'id': i, 'q': q, 'a': a, 'tag': tag, 'pos': pos, 'src': s}

def deck(i, kind, name, pos, acad, topic, attach, gap, questions=None, cards=None):
    d = {
        'id': i, 'kind': kind, 'name': name, 'pos': pos, 'acad': acad,
        'topic': topic, 'attach': attach, 'gap': gap,
    }
    if questions:
        d['questions'] = questions
    if cards:
        d['cards'] = cards
    return d

# --- Ground. No ACAD id is loaded for this position. ---
GND_GAP = (
    'FACMAN 5-2-1 says Ground\'s primary duties are listed in NAVAIR 00-80T-114 and JO 7110.65. '
    'NAVAIR 00-80T-114 is not in this app, so that primary-duty list is not quizzed. '
    'No Ground ACAD id is loaded, so this quizlet stays on the Ground position and is not given a made-up ACAD number.'
)
gnd = [
    Q('gnd-d-area', 'Ground Control is responsible for the airport movement area except what?',
      ['The runway and grass landing areas', 'Every taxiway and helo spot', 'Only the fuel pits and parking ramps', 'The CALA and the north grass'],
      0, 'Duties', 'gnd', 'The runway and the grass landing areas stay outside Ground\'s movement-area responsibility.',
      src(FAC, '5-2-1', 'DUTIES & RESPONSIBILITIES', 'excluding the runway and grass landing areas')),
    Q('gnd-d-aflcs', 'Which additional duty may Ground Control have?',
      ['Operating the Airfield Lighting Control System (AFLCS)', 'Issuing the takeoff clearance', 'Relaying an SCT IFR clearance verbatim', 'Accepting a radar handoff from SoCal'],
      0, 'Duties', 'gnd', 'AFLCS is an additional Ground duty in FACMAN. Takeoff clearance and SCT relays are not.',
      src(FAC, '5-2-1', 'DUTIES & RESPONSIBILITIES', 'Operating the Airfield Lighting Control System (AFLCS)')),
    Q('gnd-d-strips', 'Which strips may Ground generate as an additional duty?',
      ['Shore to Ship, IFR, and SVFR flight strips as necessary', 'Only VFR closed-pattern strips', 'Radar final strips for the GCA pattern', 'A strip for every vehicle on a taxiway'],
      0, 'Duties', 'gnd', 'Strip generation is additional duty b in FACMAN 5-2-1.',
      src(FAC, '5-2-1', 'DUTIES & RESPONSIBILITIES', 'Generating Shore to Ship, IFR and SVFR flight strips as necessary')),
    Q('gnd-d-words', 'Which words authorize an aircraft to taxi?',
      ['TAXI, HOLD, or PROCEED', 'CLEARED TO TAXI or CLEARED FOR TAKEOFF', 'TAXI, CONTINUE, or CLEARED', 'GO AHEAD, CONTINUE, or TAKEOFF'],
      0, 'Duties', 'gnd', 'Do not use "cleared" or "takeoff" to authorize taxi. "Continue" is not used with a hold-short.',
      src(FAC, '5-2-2', 'AIRCRAFT MOVEMENT', 'Use the words "TAXI / HOLD / PROCEED" as appropriate')),
    Q('gnd-d-priority', 'Who has priority when aircraft and vehicles are both moving?',
      ['Taxiing aircraft, except vehicles responding to an emergency', 'Any vehicle over a taxiing aircraft', 'Whichever called Ground first', 'Emergency vehicles, then all other vehicles, then aircraft'],
      0, 'Duties', 'gnd', 'Taxiing aircraft outrank vehicles unless the vehicle is responding to an emergency.',
      src(FAC, '5-2-2', 'AIRCRAFT MOVEMENT', 'Taxiing aircraft have priority over movement of vehicles except those vehicles responding to an emergency')),
    Q('gnd-d-etvs', 'Ground coordinates helo-spot or taxiway departures, runway crossings, north grass, and intersection taxi with whom?',
      ['Local Control on ETVS', 'Arrival Control on the landline', 'Flight Data on the crash phone', 'SoCal Approach on the departure frequency'],
      0, 'Duties', 'gnd', 'Include aircraft type and location. Abbreviated ETVS calls between Ground and Local are authorized.',
      src(FAC, '5-2-6', 'COORDINATION AND PHRASEOLOGY WITH LOCAL CONTROL', 'coordinate all helo spot or taxiway departures, runway crossings, north grass operations, and aircraft being taxied to an intersection with local via ETVS')),
    Q('gnd-d-deck', 'Runway use is finished. What does Ground say on ETVS?',
      ['clear deck', 'runway clear', 'crossing complete', 'deck is yours'],
      0, 'Duties', 'gnd', 'FACMAN 5-2-6: state "clear deck" on ETVS when runway use is complete.',
      src(FAC, '5-2-6', 'COORDINATION AND PHRASEOLOGY WITH LOCAL CONTROL', 'clear deck')),
    Q('gnd-d-pits', 'Where does the tower have no vehicle control?',
      ['The fuel pits, parking areas, and ramp areas', 'The runway and the taxiways', 'Helo spots Papa 1 through Papa 4', 'The north grass landing area'],
      0, 'Duties', 'gnd', 'Vehicles in the pits, parking, and ramps are outside tower vehicle control.',
      src(FAC, '5-2-3', 'VEHICLE MOVEMENT', 'The tower has no vehicle control in the fuel pits, parking areas, or ramp areas')),
    Q('gnd-d-cross', 'Before an aircraft or vehicle crosses or uses any part of an active runway, Ground must',
      ['Get Local approval, including the point or intersection', 'Say "clear deck," then cross at the nearest taxiway', 'Issue the crossing on tower frequency and tell Flight Data after', 'Get Arrival approval and the runway heading'],
      0, 'Duties', 'gnd', 'JO 7110.65 3-1-3: Ground gets Local approval first. The coordination includes where on the runway it will happen.',
      src(JO, '3-1-3', 'USE OF ACTIVE RUNWAYS', 'Ground control must obtain approval from local control before authorizing an aircraft or a vehicle to cross')),
    Q('gnd-d-done', 'The coordinated runway operation is finished. Ground must',
      ['Advise Local that the operation is complete', 'Tell Arrival the runway is released', 'Broadcast "clear deck" on Guard', 'Turn the runway lights off'],
      0, 'Duties', 'gnd', 'JO 7110.65 3-1-3 c. FACMAN\'s "clear deck" is the local way of making that report on ETVS.',
      src(JO, '3-1-3', 'USE OF ACTIVE RUNWAYS', 'The ground controller must advise the local controller when the coordinated runway operation is complete')),
    Q('gnd-d-tower', 'Which is a primary responsibility of the tower position (Local or Ground)?',
      ['Monitor and operate communications equipment', 'Issue clearances and ensure the pilot readback', 'Compile statistical data', 'Accept nonautomated radar handoffs'],
      0, 'Duties', 'gnd', 'JO 7110.65 2-10-3 tower position (LC or GC). Readback belongs to Clearance Delivery. Statistical data belongs to Flight Data.',
      src(JO, '2-10-3', 'TOWER TEAM POSITION RESPONSIBILITIES', 'Monitor and operate communications equipment')),
]

# --- Clearance / Flight Data, linked to the tower-packet clearance ACAD. ---
CD_GAP = (
    'Primary duties for Clearance Delivery and tower Flight Data are listed in NAVAIR 00-80T-114, which is not in this app. '
    'FACMAN 5-3-1 says some clearance exceptions are in the SCT LOA; that LOA is not loaded. '
    'Linked to NFG ACAD 0523 (ATC Clearance Knowledge) because this app combines Clearance and Flight Data and that is the clearance ACAD on the tower packet. '
    'Flight Data weather and release items are FACMAN 5-4 on the same position, not a separate ACAD.'
)
cd = [
    Q('cd-d-role', 'Clearance Delivery is responsible for',
      ['Obtaining, posting, and relaying ATC clearances and advisories', 'Separating arrivals on the radar scope', 'The active runway and the grass landing area', 'Updating the radar Equipment Status Board'],
      0, 'Duties', 'cd', 'That is the opening sentence of FACMAN 5-3-1.',
      src(FAC, '5-3-1', 'DUTIES & RESPONSIBILITIES', 'obtaining, posting, and relaying ATC clearances and advisories')),
    Q('cd-d-combined', 'Clearance Delivery is normally combined at which position?',
      ['Flight Data', 'Ground Control', 'Local Control', 'Radar Final'],
      0, 'Duties', 'cd', 'FACMAN 5-3-1. This app\'s Clearance / Flight Data position is that combination.',
      src(FAC, '5-3-1', 'DUTIES & RESPONSIBILITIES', 'Normally this position is combined at the Flight Data position')),
    Q('cd-d-verbatim', 'How do you pass an ATC clearance received from SCT?',
      ['Relay it to the pilot verbatim, except where the LOA allows otherwise', 'Paraphrase it after you read it back to SCT', 'Pass only the route and the squawk', 'Hold it until Arrival approves the release'],
      0, 'Duties', 'cd', 'Verbatim is the rule. The LOA text itself is not in this app.',
      src(FAC, '5-3-1', 'DUTIES & RESPONSIBILITIES', 'ATC clearances received from SCT shall be relayed to the pilot verbatim')),
    Q('cd-d-odp', 'An IFR departure is issued which of these?',
      ['An obstacle departure procedure and the initial altitude from the SCT LOA routes in Table 5-8', 'The radar vectors Arrival will use inside the GCA box', 'Only a VFR-on-top altitude from Table 5-9', 'The published missed approach for the duty runway'],
      0, 'Duties', 'cd', 'FACMAN 5-3-1 e points to the SCT LOA routes and Table 5-8.',
      src(FAC, '5-3-1', 'DUTIES & RESPONSIBILITIES', 'Aircraft departing on an IFR flight plan shall be issued an Obstacle Departure Procedures and initial altitude')),
    Q('cd-d-quntn', 'Table 5-8 initial altitude for the QUNTN departure is',
      ['3000', '4000', '3800', 'Maintain as coordinated'],
      0, 'Duties', 'cd', '4000 is BLDG, MUNN, and the VISTA VFR-on-top altitude. 3800 is the CORRI helicopter VFR-on-top altitude for Runway 21. CORRI\'s ODP altitude is "maintain as coordinated."',
      src(FAC, '5-3-1', 'DUTIES & RESPONSIBILITIES', 'QUNTN 3000')),
    Q('cd-d-vista', 'Table 5-9 VFR-on-top altitude with a clearance limit of VISTA is',
      ['4000', '3000', '3800', '2500'],
      0, 'Duties', 'cd', 'VISTA is 4000. QUNTN VFR-on-top is 3000. CORRI helicopter, Runway 21, is 3800.',
      src(FAC, '5-3-1', 'DUTIES & RESPONSIBILITIES', 'VISTA 4000')),
    Q('cd-d-box', 'An aircraft wants the CORRI ODP and to stay in the GCA box. The clearance limit is',
      ['KNFG', 'CORRI', 'VISTA', 'NFG TACAN'],
      0, 'Duties', 'cd', 'FACMAN 5-3-2. They expect vectors to Camp Pendleton after CORRI.',
      src(FAC, '5-3-2', 'GCA BOX REQUESTS', 'shall have a clearance limit of KNFG')),
    Q('cd-d-remarks', 'What goes in the flight-plan remarks for that GCA-box request?',
      ['Requesting GCA Box', 'GCA pattern approved', 'Remain in the box', 'CORRI then vectors'],
      0, 'Duties', 'cd', 'The remark is there so SoCal does not confuse the request with a normal CORRI departure.',
      src(FAC, '5-3-2', 'GCA BOX REQUESTS', 'Requesting GCA Box')),
    Q('cd-d-readback', 'JO 7110.65 says Clearance Delivery issues clearances and also',
      ['Ensures accuracy of the pilot read back', 'Ensures runway separation', 'Accepts radar handoffs', 'Activates the crash phone'],
      0, 'Duties', 'cd', 'Readback accuracy is a Clearance Delivery duty in 2-10-3. Runway separation is the tower position. The crash phone is tower flight data, as directed.',
      src(JO, '2-10-3', 'TOWER TEAM POSITION RESPONSIBILITIES', 'Issue clearances and ensure accuracy of pilot read back')),
    Q('cd-fd-assist', 'Tower flight data assists',
      ['Both Ground and Local', 'Only Clearance Delivery', 'Arrival and Final', 'The radar supervisor'],
      0, 'Duties', 'cd', 'FACMAN 5-4-1. Clearance Delivery is one of flight data\'s additional duties when the positions are combined.',
      src(FAC, '5-4-1', 'DUTIES & RESPONSIBILITIES', 'assists both the ground controller and the local controller')),
    Q('cd-fd-release', 'Tower flight data obtains a release for',
      ['All departing IFR aircraft', 'Every VFR pattern departure', 'Each GCA box from Final', 'SVFR only'],
      0, 'Duties', 'cd', 'The IFR release is additional duty a in FACMAN 5-4-1.',
      src(FAC, '5-4-1', 'DUTIES & RESPONSIBILITIES', 'Obtaining a release for all departing IFR aircraft')),
    Q('cd-fd-crash', 'Tower flight data activates the crash phone',
      ['As directed by the tower supervisor', 'On every IFR release', 'When Ground says clear deck', 'Whenever visibility is under four miles'],
      0, 'Duties', 'cd', 'Do not launch the crash phone on your own from this paragraph. The supervisor directs it.',
      src(FAC, '5-4-1', 'DUTIES & RESPONSIBILITIES', 'Activating the crash phone as directed by the tower supervisor')),
    Q('cd-fd-vis', 'Tower flight data passes a tower visibility when visibility is',
      ['Less than four miles', 'Less than three miles', 'Below the circling minimum', 'Less than one mile'],
      0, 'Duties', 'cd', 'FACMAN 5-4-2 d. Four miles is the threshold written there.',
      src(FAC, '5-4-2', 'WEATHER', 'Pass tower visibility observations whenever the visibility is less than four miles')),
    Q('cd-fd-wx', 'Hourly and special weather go to',
      ['RATCF and SCT', 'Only the tower supervisor', 'Ground and Local on ETVS', 'Final on the GCA frequency'],
      0, 'Duties', 'cd', 'FACMAN 5-4-2 b. PIREPs go to the weather office and to RATCF.',
      src(FAC, '5-4-2', 'WEATHER', 'Pass hourly and special weather observations to RATCF and SCT')),
]

LCL_GAP = (
    'FACMAN 5-5-1 says the local controller\'s primary duties are listed in NAVAIR 00-80T-114, which is not in this app. '
    'These items are only the local duties FACMAN 5-5 and JO 7110.65 spell out. '
    'Linked to NFG ACAD 0530 / 0531 because that is the loaded Local ACAD for vehicle and aircraft separation. Local has no duties-titled ACAD.'
)
lcl = [
    Q('lcl-d-where', 'FACMAN says the local controller\'s primary duties are listed in',
      ['NAVAIR 00-80T-114', 'JO 7110.65 only', 'The Camp Pendleton AOM only', 'OPNAVINST 3500.39'],
      0, 'Duties', 'lcl', 'That NAVAIR manual is not loaded. Do not treat this quizlet as the full primary-duty list.',
      src(FAC, '5-5-1', 'DUTIES & RESPONSIBILITIES', "The local controller's primary duties are listed in NAVAIR 00-80T-114")),
    Q('lcl-d-rwy', 'Who has primary responsibility for operations on the active runway?',
      ['The local controller', 'Ground Control', 'Flight Data', 'Arrival Control'],
      0, 'Duties', 'lcl', 'JO 7110.65 3-1-3. Local also controls use of those runways.',
      src(JO, '3-1-3', 'USE OF ACTIVE RUNWAYS', 'The local controller has primary responsibility for operations conducted on the active runway')),
    Q('lcl-d-cross', 'Local authorizes another controller to cross an active runway. The call must',
      ['Name the runway and the point or intersection, and start with "cross"', 'Go out only on the crash phone', 'Be the words "clear deck" plus the call sign', 'Be written on the strip before the aircraft calls'],
      0, 'Duties', 'lcl', 'JO 7110.65 3-1-3 b. Say the runway and the point, preceded by "cross."',
      src(JO, '3-1-3', 'USE OF ACTIVE RUNWAYS', 'verbally specify the runway to be crossed and the point/intersection at the runway where the operation will occur')),
    Q('lcl-d-spots', 'Before Local uses a helo spot or taxiway that normally belongs to Ground, Local',
      ['Coordinates with Ground on ETVS', 'Tells Arrival on the landline', 'Has Flight Data call SoCal', 'Announces it on Guard'],
      0, 'Duties', 'lcl', 'FACMAN 5-5-3. Abbreviated ETVS between Local and Ground is authorized.',
      src(FAC, '5-5-3', 'COORDINATION BETWEEN POSITIONS', 'helo spots and taxiways')),
    Q('lcl-d-fullstop', 'Helo-spot use is limited to',
      ['Departures and approaches to a full stop', 'Touch-and-gos and low approaches', 'Any pattern operation by any helicopter', 'Departures only'],
      0, 'Duties', 'lcl', 'Touch-and-gos and low approaches to the spots are not authorized.',
      src(FAC, '5-5-3', 'COORDINATION BETWEEN POSITIONS', 'limited to departures and approaches to a full stop')),
    Q('lcl-d-p3', 'All helicopter classifications are authorized on which spot?',
      ['P-3', 'P-1', 'P-4', 'The north grass'],
      0, 'Duties', 'lcl', 'P-1 and P-4 are the restricted spots, not P-3.',
      src(FAC, '5-5-3', 'COORDINATION BETWEEN POSITIONS', 'All helo classifications are authorized for use on P-3')),
    Q('lcl-d-p1', 'P-1 and P-4 are restricted to',
      ['SUCO and UH1Y', 'All helicopters', 'MV-22 only', 'CH-53 only'],
      0, 'Duties', 'lcl', 'The restriction is there to limit FOD and damage to parked aircraft on the ramp.',
      src(FAC, '5-5-3', 'COORDINATION BETWEEN POSITIONS', 'P-1 and P-4 are restricted to SUCO and UH1Y aircraft')),
    Q('lcl-d-traffic', 'Local provides traffic advisories to',
      ['Arrival and Final', 'Only Ground', 'SoCal Approach', 'Flight Data for every VFR closed pattern'],
      0, 'Duties', 'lcl', 'When RATCF/GCA has no traffic, the tower does not have to coordinate VFR tower departures, arrivals, and traffic.',
      src(FAC, '5-5-3', 'COORDINATION BETWEEN POSITIONS', 'providing traffic advisories to the arrival and final controllers')),
    Q('lcl-d-7600', 'A VFR aircraft with lost communications will',
      ['Remain VFR and squawk 7600', 'Squawk 7700 and climb', 'Remain VFR and squawk 7600 only after entering IMC', 'Switch to 243.0 and hold at OCN'],
      0, 'Duties', 'lcl', 'FACMAN 5-5-2. 7700 is not the lost-comm code in this paragraph.',
      src(FAC, '5-5-2', 'LOST COMMUNICATIONS', 'remain VFR and squawk 7600')),
    Q('lcl-d-orbit', 'That lost-comm aircraft, per FACMAN citing the AOM, should',
      ['Enter Class D by the normal course rules and orbit northwest of the airport', 'Enter the overhead break at South Initial', 'Climb to 3000 direct NFG', 'Hold at CUPIS'],
      0, 'Duties', 'lcl', 'Day and night light signals are in the same paragraph. The orbit is northwest, not the overhead.',
      src(FAC, '5-5-2', 'LOST COMMUNICATIONS', 'enter Class D via normal course rules and orbit northwest of the airport')),
    Q('lcl-d-sep', 'A primary responsibility of the tower position (Local or Ground) is to',
      ['Ensure separation and initiate control instructions', 'Issue the IFR clearance and check the readback', 'Compile statistical data and report weather', 'Accept nonautomated handoffs and point outs'],
      0, 'Duties', 'lcl', 'JO 7110.65 2-10-3. Clearances are Clearance Delivery. Statistical data and weather are Flight Data. Handoffs are the radar associate.',
      src(JO, '2-10-3', 'TOWER TEAM POSITION RESPONSIBILITIES', 'Ensure separation')),
]

RFD_GAP = (
    'FACMAN 6-3-1 says other radar flight data duties are set forth in NAVAIR 00-80T-114, which is not in this app. '
    'Linked to NFG ACAD 0523 / 0538 (Clearances and Radar Coordination) because the paragraph\'s primary function is coordination with the tower and final.'
)
rfd = [
    Q('rfd-d-fn', 'The primary function of radar flight data is to',
      ['Coordinate arrival information with the tower and the final controllers', 'Control the PAR final', 'Issue IFR clearances to departures', 'Separate traffic in the tower pattern'],
      0, 'Duties', 'rfd', 'FACMAN 6-3-1. This is radar flight data, not the tower flight data position.',
      src(FAC, '6-3-1', 'DUTIES & RESPONSIBILITIES', 'coordinate arrival information with the tower and final controllers')),
    Q('rfd-d-brief', 'What brief does the data controller get from the arrival controller?',
      ['A complete brief on duty limitations', 'The ATIS code only', 'The PAR decision height', 'The tower crash-phone script'],
      0, 'Duties', 'rfd', 'Take the duty-limitation brief before you start moving traffic.',
      src(FAC, '6-3-1', 'DUTIES & RESPONSIBILITIES', 'receive a complete brief from the arrival controller on duty limitations')),
    Q('rfd-d-approve', 'Radar flight data does not initiate or accept a handoff, point out, or release unless',
      ['The arrival controller or the radar supervisor approves it', 'Local says clear deck', 'The aircraft is inside 10 miles', 'The strip is posted'],
      0, 'Duties', 'rfd', 'Approval comes from Arrival or the radar supervisor, not from the strip being posted.',
      src(FAC, '6-3-1', 'DUTIES & RESPONSIBILITIES', 'shall not take action to initiate or accept handoffs, point outs, or releases without approval from the arrival controller or radar supervisor')),
    Q('rfd-d-wx', 'Receiving and posting the current weather and the runway in use is an additional duty of',
      ['Radar flight data', 'The final controller', 'Clearance Delivery', 'Ground Control'],
      0, 'Duties', 'rfd', 'FACMAN 6-3-1 a.',
      src(FAC, '6-3-1', 'DUTIES & RESPONSIBILITIES', 'Receiving and posting current weather and runway in use')),
    Q('rfd-d-board', 'Who updates the Equipment Status Board as an additional duty in this paragraph?',
      ['Radar flight data', 'The final controller', 'Local Control', 'SoCal'],
      0, 'Duties', 'rfd', 'FACMAN 6-3-1 b.',
      src(FAC, '6-3-1', 'DUTIES & RESPONSIBILITIES', 'Updating the Equipment Status Board')),
    Q('rfd-d-jo', 'JO 7110.65 lists which as a radar flight data responsibility?',
      ['Operate interphones, and process and forward flight plan information', 'Ensure separation and initiate control instructions', 'Issue the landing clearance on final', 'Monitor and operate the aircraft radios as the radar position'],
      0, 'Duties', 'rfd', '2-10-2 radar flight data. Separation and the radios belong to the radar position.',
      src(JO, '2-10-2', 'TERMINAL RADAR/NONRADAR TEAM POSITION RESPONSIBILITIES', 'Process and forward flight plan information')),
    Q('rfd-d-stats', 'Compiling statistical data is listed for which terminal radar team position?',
      ['Radar flight data', 'Radar position', 'Radar associate', 'Radar coordinator'],
      0, 'Duties', 'rfd', 'JO 7110.65 2-10-2, radar flight data item (c).',
      src(JO, '2-10-2', 'TERMINAL RADAR/NONRADAR TEAM POSITION RESPONSIBILITIES', 'Compile statistical data')),
]

FIN_GAP = (
    'FACMAN 6-2-1 says additional final-controller duties are outlined in NAVAIR 00-80T-114, which is not in this app. '
    'Linked to NFG ACAD 0533 (Radar Final Control).'
)
fin = [
    Q('fin-d-land', 'The final controller obtains the landing clearance from whom, and then does what?',
      ['From the tower, and relays it to the pilot on final', 'From Arrival, and relays it to the tower', 'From the pilot, and relays it to Ground', 'From radar flight data, and posts it'],
      0, 'Duties', 'fin', 'FACMAN 6-2-1 a. You get it from the tower and you say it to the pilot.',
      src(FAC, '6-2-1', 'DUTIES & RESPONSIBILITIES', 'Obtaining landing clearance from the tower and relaying to the pilot on final approach')),
    Q('fin-d-verbatim', 'Traffic, clearances, restrictions, and other instructions from the tower or the Radar Supervisor are',
      ['Relayed verbatim', 'Paraphrased into shorter GCA calls', 'Passed only if the pilot asks', 'Coordinated with SoCal before they are issued'],
      0, 'Duties', 'fin', 'FACMAN 6-2-1 b. Do not clean up the wording.',
      src(FAC, '6-2-1', 'DUTIES & RESPONSIBILITIES', 'from the tower or Radar Supervisor verbatim')),
    Q('fin-d-clr', 'An aircraft is on final to a towered airport. You obtain and issue',
      ['A clearance to land, touch-and-go, or low approach, and the surface wind', 'Only the runway in use', 'The missed approach and no clearance', 'A VFR-on-top altitude'],
      0, 'Duties', 'fin', 'JO 7110.65 5-10-13 a. The wind goes with the clearance.',
      src(JO, '5-10-13', 'TOWER CLEARANCE', 'obtain a clearance to land, touch-and-go, or make low approach. Issue the clearance and the surface wind')),
    Q('fin-d-noclr', 'The tower clearance is not obtained, or it is canceled. You',
      ['Tell the aircraft and issue alternative instructions', 'Continue and clear the aircraft to land', 'Send the aircraft to Ground', 'Hold the clearance until decision height'],
      0, 'Duties', 'fin', 'JO 7110.65 5-10-13 b. Do not invent a landing clearance.',
      src(JO, '5-10-13', 'TOWER CLEARANCE', 'If the clearance is not obtained or is canceled, inform the aircraft and issue alternative instructions')),
    Q('fin-d-phrase', 'The phraseology for a canceled or missing tower clearance begins',
      ['TOWER CLEARANCE CANCELED/NOT RECEIVED', 'EXECUTE MISSED APPROACH, RADAR CONTACT LOST', 'NO GLIDEPATH INFORMATION AVAILABLE', 'CLEARED TO LAND'],
      0, 'Duties', 'fin', 'Then give the alternative instructions. The other phrases are for a different problem.',
      src(JO, '5-10-13', 'TOWER CLEARANCE', 'TOWER CLEARANCE CANCELED/NOT RECEIVED')),
    Q('fin-d-dogleg', 'The aircraft is on the dogleg. The final controller tells Arrival',
      ['Call sign, position, RADAR CONTACT', 'YOUR CONTROL', 'BUTTON number ON THE GO', 'STANDBY FOR FINAL CONTROLLER'],
      0, 'Duties', 'fin', 'FACMAN 6-2-2 a. YOUR CONTROL is Arrival transferring the aircraft to you, not your call to Arrival.',
      src(FAC, '6-2-2', 'INTRAFACILITY HANDOFFS', 'when the aircraft is on dogleg, will advise the arrival controller of radar contact')),
    Q('fin-d-ma', 'On a missed approach or a waveoff, the final controller issues instructions',
      ['In accordance with FACMAN paragraph 6-4-8', 'From the VFR pattern-altitude table', 'By telling the aircraft to squawk 7600', 'Only after the aircraft passes the threshold'],
      0, 'Duties', 'fin', 'FACMAN 6-2-4 points the instruction to 6-4-8. It does not restate the procedure in 6-2-4.',
      src(FAC, '6-2-4', 'MISSED APPROACH / WAVE OFF INSTRUCTIONS', 'in accordance with Paragraph 6-4-8')),
    Q('fin-d-handoff', 'Which action is a primary responsibility of the radar position?',
      ['Accept and initiate automated handoffs', 'Compile statistical data', 'Only process and forward flight plan information', 'Observe and report the weather'],
      0, 'Duties', 'fin', 'JO 7110.65 2-10-2 radar position. Statistical data, flight-plan forwarding, and weather are flight-data duties.',
      src(JO, '2-10-2', 'TERMINAL RADAR/NONRADAR TEAM POSITION RESPONSIBILITIES', 'Accept and initiate automated handoffs')),
]

ARR_GAP = (
    'These items are the duties written in FACMAN 6-4-1. Anything that manual only points at NAVAIR 00-80T-114 is not quizzed. '
    'Linked to NFG ACAD 0536 (Arrival/Departure/Approach Control Knowledge).'
)
arr = [
    Q('arr-d-combine', 'At Camp Pendleton the Arrival position combines',
      ['Arrival and departure functions', 'Only the PAR final', 'Tower Local and Ground', 'Clearance Delivery and Flight Data'],
      0, 'Duties', 'arr', 'FACMAN 6-4-1. Departure is part of this position, not a separate radar scope.',
      src(FAC, '6-4-1', 'DUTIES & RESPONSIBILITIES', 'combine arrival and departure functions')),
    Q('arr-d-interval', 'You set the interval between successive approaches and departures by considering',
      ['Weather, runway, NAVAID adequacy, communications, aircraft types, and anything else that affects the operation', 'Only a fixed 3-mile interval', 'Only wake category', 'Only the tower pattern-capacity table'],
      0, 'Duties', 'arr', 'FACMAN 6-4-1 a lists those factors. It does not give a single mileage.',
      src(FAC, '6-4-1', 'DUTIES & RESPONSIBILITIES', 'determining the interval to be used between successive approaches / departures')),
    Q('arr-d-clnc', 'Arrival issues clearances to',
      ['Aircraft operating under arrival control jurisdiction', 'Every VFR aircraft in the tower pattern', 'Aircraft on the runway', 'Vehicles on the taxiway'],
      0, 'Duties', 'arr', 'FACMAN 6-4-1 b. Runway and taxiway clearances are tower.',
      src(FAC, '6-4-1', 'DUTIES & RESPONSIBILITIES', 'Issuing clearances to aircraft operating under arrival control jurisdiction')),
    Q('arr-d-ho', 'Radar handoffs and point outs with Approach Control are',
      ['Initiated and accepted by Arrival', 'Initiated only by radar flight data', 'Passed through Local', 'Accepted only by Final'],
      0, 'Duties', 'arr', 'FACMAN 6-4-1 c. Radar flight data does not start those without Arrival or the supervisor.',
      src(FAC, '6-4-1', 'DUTIES & RESPONSIBILITIES', 'Initiating and accepting radar handoffs / point outs with Approach Control')),
    Q('arr-d-emer', 'An emergency aircraft under Arrival receives',
      ['Assistance and priority handling', 'The same sequence as a practice approach', 'Vectors only after the GCA pattern is empty', 'A handoff to flight data to work the emergency'],
      0, 'Duties', 'arr', 'FACMAN 6-4-1 d says assistance and priority services.',
      src(FAC, '6-4-1', 'DUTIES & RESPONSIBILITIES', 'Providing assistance and priority services to emergency aircraft')),
    Q('arr-d-extra', 'Additional radar services in the arrival area are provided',
      ['As workload permits', 'Only inside the final-approach gate', 'Only while the radar supervisor is plugged in', 'Instead of IFR separation'],
      0, 'Duties', 'arr', 'Surveillance of the area is the duty. Extra services wait on workload. FACMAN 6-4-1 e.',
      src(FAC, '6-4-1', 'DUTIES & RESPONSIBILITIES', 'providing additional radar services, as workload permits')),
    Q('arr-d-count', 'How many aircraft may be in the GCA pattern?',
      ['No fixed number. Each controller limits the pattern to what they can handle', 'Three', 'One on final and one on downwind', 'Five'],
      0, 'Duties', 'arr', 'The note in FACMAN 6-4-1 says there is no restriction, and that you know your own limit.',
      src(FAC, '6-4-1', 'DUTIES & RESPONSIBILITIES', 'There are no restrictions on the number of aircraft permitted in the GCA pattern')),
    Q('arr-d-who', 'Who may limit how many aircraft are in the pattern?',
      ['Each controller, using their own judgment', 'Only the facility watch officer', 'Only SoCal', 'Only radar flight data'],
      0, 'Duties', 'arr', 'Supervisors should know the controller\'s limits and the traffic before they assign the position. The authority to limit the pattern is the controller\'s.',
      src(FAC, '6-4-1', 'DUTIES & RESPONSIBILITIES', 'Each controller has the authority to limit the number of aircraft in the pattern based on their best judgment')),
]

ABN_GAP = (
    'FACMAN 6-2-3 says the list of final-approach abnormalities is in JO 7110.65 and the procedures are in NAVAIR 00-80T-114. '
    'That NAVAIR is not in this app, so no Camp Pendleton abnormality procedure was written from it. '
    'These cards use the actions JO 7110.65 states. Linked to NFG ACAD 0533 because FACMAN puts 6-2-3 in Radar Final.'
)
abn = [
    C('abn-when', 'A listed abnormality makes a safe approach questionable. What do you do?',
      'If the runway environment is not in sight, have the aircraft execute a missed approach when one was already given, or climb to or maintain a specified altitude and fly a specified course.',
      'Abnormalities', 'fin', src(JO, '5-10-14', 'FINAL APPROACH ABNORMALITIES', 'execute a missed approach if previously given')),
    C('abn-after-dh', 'On a PAR, when do abnormality conditions a, b, and c stop applying?',
      'After the aircraft passes decision height.',
      'Abnormalities', 'fin', src(JO, '5-10-14', 'FINAL APPROACH ABNORMALITIES', 'do not apply after the aircraft passes decision height on a PAR approach')),
    C('abn-four', 'What are the four final-approach abnormality conditions?',
      'Safety limits exceeded or radical target deviations. Position or identification in doubt. Radar contact lost or a malfunctioning radar suspected. Airport conditions or traffic preclude completion.',
      'Abnormalities', 'fin', src(JO, '5-10-14', 'FINAL APPROACH ABNORMALITIES', 'Safety limits are exceeded or radical target deviations are observed')),
    C('abn-phrase-abc', 'Phraseology for abnormality conditions a through c?',
      '(Reason) IF RUNWAY/APPROACH LIGHTS/RUNWAY LIGHTS NOT IN SIGHT, EXECUTE MISSED APPROACH/(alternative instructions).',
      'Abnormalities', 'fin', src(JO, '5-10-14', 'FINAL APPROACH ABNORMALITIES', 'IF RUNWAY/APPROACH LIGHTS/RUNWAY LIGHTS NOT IN SIGHT, EXECUTE MISSED APPROACH')),
    C('abn-phrase-d', 'Phraseology when airport conditions or traffic preclude completing the approach?',
      'EXECUTE MISSED APPROACH/(alternative instructions), (reason).',
      'Abnormalities', 'fin', src(JO, '5-10-14', 'FINAL APPROACH ABNORMALITIES', 'EXECUTE MISSED APPROACH/(alternative instructions), (reason)')),
    C('abn-ils', 'The pilot asks to continue on an ILS or another aid after you break the approach off. What may you do?',
      'If the pilot requests it, you may approve continuing via ILS or another navigational aid or approach aid.',
      'Abnormalities', 'fin', src(JO, '5-10-14', 'FINAL APPROACH ABNORMALITIES', 'approval may be granted to proceed with the approach via ILS or another navigational aid/approach aid')),
    C('abn-lost-before', 'Radar contact is lost and the aircraft has not started final approach. What do you do?',
      'Clear the aircraft to an appropriate NAVAID or fix for an instrument approach.',
      'Abnormalities', 'arr', src(JO, '5-10-5', 'RADAR CONTACT LOST', 'clear the aircraft to an appropriate NAVAID/fix for an instrument approach')),
    C('abn-asr-stop', 'When do you discontinue surveillance approach guidance?',
      'When the pilot requests it, when you believe a safe approach to the MAP is questionable, or when the aircraft is over the MAP.',
      'Abnormalities', 'fin', src(JO, '5-11-6', 'APPROACH GUIDANCE TERMINATION', 'Discontinue surveillance approach guidance when')),
    C('abn-asr-sight', 'Surveillance guidance is stopped and the runway or the lights are not reported in sight. What do you issue?',
      'The aircraft\'s position, then: IF RUNWAY, or APPROACH/RUNWAY LIGHTS NOT IN SIGHT, EXECUTE MISSED APPROACH, plus the missed-approach instructions.',
      'Abnormalities', 'fin', src(JO, '5-11-6', 'APPROACH GUIDANCE TERMINATION', 'IF RUNWAY, or APPROACH/RUNWAY LIGHTS NOT IN SIGHT, EXECUTE MISSED APPROACH')),
    C('abn-observed', 'You see something wrong with an aircraft, or the pilot asks you to look. What do you say?',
      '(Item) APPEAR/S (observed condition). Example: "Landing gear appears up."',
      'Abnormalities', 'lcl', src(JO, '3-1-10', 'OBSERVED ABNORMALITIES', 'inform an aircraft of any observed abnormal aircraft condition')),
    C('abn-facman-where', 'FACMAN 6-2-3: where is the abnormality list, and where are the procedures?',
      'The list is in JO 7110.65. The procedures are in NAVAIR 00-80T-114. That NAVAIR is not loaded in this app.',
      'Abnormalities', 'fin', src(FAC, '6-2-3', 'FINAL APPROACH ABNORMALITIES', 'A listing of final approach abnormalities are found in the FAA JO 7110.65')),
    C('abn-wave', 'Final controller, missed approach or waveoff. Which FACMAN paragraph has the instructions you issue?',
      'Paragraph 6-4-8.',
      'Abnormalities', 'fin', src(FAC, '6-2-4', 'MISSED APPROACH / WAVE OFF INSTRUCTIONS', 'in accordance with Paragraph 6-4-8')),
    C('abn-issue-map', 'Before final descent for a full stop, any part of the final will be in IFR. What do you issue?',
      'A specific missed approach procedure approved for the radar approach being conducted.',
      'Abnormalities', 'fin', src(JO, '5-10-11', 'MISSED APPROACH', 'issue a specific missed approach procedure approved for the radar approach being conducted')),
    C('abn-map-phrase', 'Phraseology for issuing that missed approach procedure?',
      'YOUR MISSED APPROACH PROCEDURE IS (missed approach procedure).',
      'Abnormalities', 'fin', src(JO, '5-10-11', 'MISSED APPROACH', 'YOUR MISSED APPROACH PROCEDURE IS')),
    C('abn-usaf', 'When may a controller skip missed-approach instructions to a locally assigned or attached USAF aircraft?',
      'Where those instructions are published in base flying regulations. The note is marked USAF. It is not a Marine exception.',
      'Abnormalities', 'fin', src(JO, '5-10-11', 'MISSED APPROACH', 'controllers need not issue missed approach instructions to locally assigned/attached aircraft')),
]

RFC_GAP = (
    'NAVAIR 00-80T-114 is not in this app. FACMAN 6-2-1 points additional final-controller duties there, and FACMAN 6-2-3 points abnormality procedures there. '
    'These cards are the duties FACMAN 6-2-1 states and the PAR actions in JO 7110.65 sections 5-10 and 5-12. '
    'Linked to NFG ACAD 0533 (Radar Final Control).'
)
rfc = [
    C('rfc-duty-land', 'Final controller: where does the landing clearance come from, and who hears it?',
      'Obtain it from the tower and relay it to the pilot on final.',
      'Duties', 'fin', src(FAC, '6-2-1', 'DUTIES & RESPONSIBILITIES', 'Obtaining landing clearance from the tower and relaying to the pilot on final approach')),
    C('rfc-duty-relay', 'How do you pass instructions you got from the tower or the Radar Supervisor?',
      'Relay the traffic information, clearances, restrictions, and other instructions verbatim.',
      'Duties', 'fin', src(FAC, '6-2-1', 'DUTIES & RESPONSIBILITIES', 'from the tower or Radar Supervisor verbatim')),
    C('rfc-duty-navair', 'Where does FACMAN put the final controller\'s additional duties?',
      'NAVAIR 00-80T-114. That manual is not loaded here, so those additional duties are not on this card.',
      'Duties', 'fin', src(FAC, '6-2-1', 'DUTIES & RESPONSIBILITIES', 'Additional duties are outlined in NAVAIR 00-80T-114')),
    C('rfc-dh-stop', 'On a PAR, abnormality conditions a through c no longer apply after what?',
      'After the aircraft passes decision height. Condition d, airport or traffic, is not in that exception.',
      'Abnormalities', 'fin', src(JO, '5-10-14', 'FINAL APPROACH ABNORMALITIES', 'do not apply after the aircraft passes decision height on a PAR approach')),
    C('rfc-elev-now', 'PAR elevation fails during the approach. What do you do first?',
      'Discontinue PAR instructions. Tell the aircraft to take over visually or, if unable, to execute a missed approach.',
      'PAR', 'fin', src(JO, '5-12-10', 'ELEVATION FAILURE', 'Discontinue PAR instructions and tell the aircraft to take over visually or if unable, to execute a missed approach')),
    C('rfc-elev-phrase', 'Elevation-failure phraseology',
      'NO GLIDEPATH INFORMATION AVAILABLE. IF RUNWAY, APPROACH/RUNWAY LIGHTS, NOT IN SIGHT, EXECUTE MISSED APPROACH/(alternative instructions).',
      'PAR', 'fin', src(JO, '5-12-10', 'ELEVATION FAILURE', 'NO GLIDEPATH INFORMATION AVAILABLE')),
    C('rfc-elev-offer', 'Elevation failed and a surveillance approach exists for the same runway. What do you offer?',
      'Tell the aircraft a surveillance approach can be given. Use ASR or PAR azimuth. With PAR azimuth, say that mileages will be from touchdown.',
      'PAR', 'fin', src(JO, '5-12-10', 'ELEVATION FAILURE', 'inform the aircraft that a surveillance approach can be given')),
    C('rfc-elev-before', 'PAR elevation is already inoperative before you start the approach. What do you apply?',
      'Paragraph 5-12-10 a2: offer the surveillance approach. Do not start a precision approach on a failed elevation display.',
      'PAR', 'fin', src(JO, '5-12-10', 'ELEVATION FAILURE', 'inoperative before starting a precision approach, apply subparagraph a2')),
    C('rfc-asr-out', 'The ASR is unusable. When may you still run a PAR?',
      'When a nonradar approach will put the aircraft over a NAVAID or DME fix inside precision-radar coverage, or an adjacent radar facility can hand the aircraft directly to the PAR controller.',
      'PAR', 'fin', src(JO, '5-12-11', 'SURVEILLANCE UNUSABLE', 'PAR approaches may be conducted when the ASR is unusable')),
    C('rfc-glide', 'When do you say APPROACHING GLIDEPATH?',
      'About 10 to 30 seconds before final descent.',
      'PAR', 'fin', src(JO, '5-12-1', 'GLIDEPATH NOTIFICATION', 'approximately 10 to 30 seconds before final descent')),
    C('rfc-dh-ask', 'When do you give the pilot the decision height?',
      'When the pilot requests it. Say DECISION HEIGHT and the number of feet.',
      'PAR', 'fin', src(JO, '5-12-2', 'DECISION HEIGHT (DH) NOTIFICATION', 'Provide the DH to any pilot who requests it')),
    C('rfc-begin', 'The aircraft reaches the point where final descent starts. What do you say?',
      'BEGIN DESCENT.',
      'PAR', 'fin', src(JO, '5-12-3', 'DESCENT INSTRUCTION', 'BEGIN DESCENT')),
    C('rfc-rate', 'How often should you transmit on a precision final, and what do you not do with the microphone?',
      'About every 5 seconds. Do not key the transmitter continuously.',
      'PAR', 'fin', src(JO, '5-12-4', 'GLIDEPATH AND COURSE INFORMATION', 'should occur approximately every 5 seconds')),
    C('rfc-trend', 'How may you modify trend information?',
      'With RAPIDLY or SLOWLY, as appropriate. Example: going above glidepath, or left of course and correcting.',
      'PAR', 'fin', src(JO, '5-12-4', 'GLIDEPATH AND COURSE INFORMATION', 'modified by the terms "RAPIDLY" or "SLOWLY," as appropriate')),
    C('rfc-mile', 'How often do you give distance from touchdown on final?',
      'At least once each mile.',
      'PAR', 'fin', src(JO, '5-12-5', 'DISTANCE FROM TOUCHDOWN', 'at least once each mile on final approach')),
    C('rfc-atdh', 'The aircraft reaches the published decision height. What do you say?',
      'AT DECISION HEIGHT.',
      'PAR', 'fin', src(JO, '5-12-6', 'DECISION HEIGHT', 'AT DECISION HEIGHT')),
    C('rfc-below', 'Glidepath and course information below decision height is',
      'Advisory only. 14 CFR 91.175 is the pilot\'s rule for going below decision height.',
      'PAR', 'fin', src(JO, '5-12-7', 'POSITION ADVISORIES', 'below decision height is advisory only')),
    C('rfc-lights', 'The aircraft is passing over the approach lights. What do you say?',
      'OVER APPROACH LIGHTS.',
      'PAR', 'fin', src(JO, '5-12-7', 'POSITION ADVISORIES', 'OVER APPROACH LIGHTS')),
    C('rfc-until', 'You keep giving glidepath and course information until',
      'The aircraft passes over the landing threshold.',
      'PAR', 'fin', src(JO, '5-12-7', 'POSITION ADVISORIES', 'until the aircraft passes over threshold')),
    C('rfc-stop', 'When do you discontinue precision approach guidance?',
      'The pilot asks; you believe a safe approach to the threshold is questionable; the aircraft passes over the landing threshold; or the pilot reports the runway or approach lights in sight and asks, or says, they will proceed visually.',
      'PAR', 'fin', src(JO, '5-12-8', 'APPROACH GUIDANCE TERMINATION', 'continuation of a safe approach to the landing threshold is questionable')),
    C('rfc-not-visual', 'The pilot says "runway in sight" or "visual." Is that a request to proceed visually?',
      'No. That report alone is not a request to proceed visually.',
      'PAR', 'fin', src(JO, '5-12-8', 'APPROACH GUIDANCE TERMINATION', 'is not a request to proceed visually')),
    C('rfc-freq', 'After you tell the aircraft to proceed visually, which frequency do they stay on?',
      'The final controller\'s frequency until touchdown, unless you instruct otherwise. PAR procedures stop, and you keep monitoring final and the frequency.',
      'PAR', 'fin', src(JO, '5-12-8', 'APPROACH GUIDANCE TERMINATION', "remain on final controller's frequency until touchdown")),
    C('rfc-noclr', 'The tower clearance is canceled or never arrives. What do you say?',
      'TOWER CLEARANCE CANCELED/NOT RECEIVED, then the alternative instructions.',
      'PAR', 'fin', src(JO, '5-10-13', 'TOWER CLEARANCE', 'TOWER CLEARANCE CANCELED/NOT RECEIVED')),
]

DECKS = [
    deck('duties-cd', 'quiz', 'Duties and responsibilities', 'cd', 'ACAD-0523', 'Duties', 'cd', CD_GAP, questions=cd),
    deck('duties-gnd', 'quiz', 'Duties and responsibilities', 'gnd', '', 'Duties', 'gnd', GND_GAP, questions=gnd),
    deck('duties-lcl', 'quiz', 'Duties and responsibilities', 'lcl', 'ACAD-0530 / ACAD-0531', 'Duties', 'lcl', LCL_GAP, questions=lcl),
    deck('duties-rfd', 'quiz', 'Duties and responsibilities', 'rfd', 'ACAD-0523/0538', 'Duties', 'rfd', RFD_GAP, questions=rfd),
    deck('duties-fin', 'quiz', 'Duties and responsibilities', 'fin', 'ACAD-0533', 'Duties', 'fin', FIN_GAP, questions=fin),
    deck('duties-arr', 'quiz', 'Duties and responsibilities', 'arr', 'ACAD-0536', 'Duties', 'arr', ARR_GAP, questions=arr),
    deck('approach-abnormal', 'cards', 'Approach abnormalities', 'fin', 'ACAD-0533', 'Abnormalities', ['fin', 'arr'], ABN_GAP, cards=abn),
    deck('rfc-study', 'cards', 'Radar final study', 'fin', 'ACAD-0533', 'Radar final', 'fin', RFC_GAP, cards=rfc),
]

def items_of(d):
    return list(d.get('questions') or []) + list(d.get('cards') or [])

def main():
    bad = []
    outdir = SITE / 'data' / 'decks'
    outdir.mkdir(parents=True, exist_ok=True)
    counts = {}
    for d in DECKS:
        for it in items_of(d):
            s = it['src']
            if not quote_ok(s['doc'], s['pg'], s['hl']):
                bad.append(f"{d['id']} {it['id']} :: {s['pg']} :: {s['hl']}")
        path = outdir / (d['id'] + '.json')
        path.write_text(json.dumps(d, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
        n = len(d.get('questions') or d.get('cards') or [])
        counts[d['id']] = n
        print(f"{d['id']}: {n}")
    if bad:
        print('\nQUOTES NOT FOUND')
        for b in bad:
            print(' -', b)
        raise SystemExit(1)
    print('quotes ok', sum(counts.values()))

if __name__ == '__main__':
    main()
