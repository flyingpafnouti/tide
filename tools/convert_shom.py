#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Convertisseur des fichiers de courants de maree SHOM (atlas "Courants de maree 2D")
vers un JSON exploitable par l'application web.

Format source (decrit dans _lisezmoi.txt du SHOM) :
  - En-tete : nom du port de reference (27 car. max). Suffixe ".BM" => reference
    Basse Mer, sinon reference Pleine Mer (PM).
  - Pour chaque point, 3 lignes :
      L1 : position WGS84.
           Latitude  sDDMM.mmm   (positive au Nord)
           Longitude sDDDMM.mmm  (positive vers l'Est)
      L2 : courants de VIVE-EAU  (coef 95), en dixiemes de noeud,
           heure par heure de -6h a +6h par rapport a PM (ou BM).
           13 composantes Ouest-Est, un '*', puis 13 composantes Sud-Nord.
           Positif vers l'Est et vers le Nord. Champs a largeur fixe de 3 car.
      L3 : courants de MORTE-EAU (coef 45), meme format.

Sortie : un dictionnaire JSON (voir --help) avec, pour chaque point,
les composantes u (Est) et v (Nord) converties en NOEUDS pour vive-eau et morte-eau.

Aucune donnee n'est inventee ni interpolee : on ne fait que decoder le format.
"""
import json
import os
import re
import sys

HOURS = list(range(-6, 7))  # -6 .. +6 => 13 valeurs


def parse_coord(token, minutes_digits_before_dot=2):
    """Decode sDDMM.mmm (lat) ou sDDDMM.mmm (lon) en degres decimaux.

    La partie entiere se termine par 2 chiffres de minutes ; le reste = degres.
    Le signe peut etre '-' ou absent (positif). '.mmm' = fraction de minute.
    """
    token = token.strip()
    sign = 1
    if token.startswith('-'):
        sign = -1
        token = token[1:]
    elif token.startswith('+'):
        token = token[1:]
    int_part, _, frac = token.partition('.')
    frac = frac or '0'
    # minutes = 2 derniers chiffres de la partie entiere + fraction decimale
    if len(int_part) < 2:
        raise ValueError("coord trop courte: %r" % token)
    deg = int(int_part[:-2] or '0')
    minutes = float(int_part[-2:] + '.' + frac)
    return sign * (deg + minutes / 60.0)


def parse_current_line(line):
    """Retourne (u_list, v_list) en dixiemes de noeud (entiers).

    Champs a largeur fixe de 3 caracteres. La partie u precede '*',
    la partie v suit '*' (avec un espace separateur unique)."""
    line = line.rstrip('\n').rstrip('\r').rstrip('\t')
    star = line.index('*')
    u_str = line[:star]
    # Apres '*', les composantes v commencent immediatement, en champs a
    # largeur fixe de 3 caracteres (ex: '*-12 -8...' ou '*  7  6...').
    v_str = line[star + 1:]

    def chunks(s):
        vals = []
        for i in range(0, len(s), 3):
            piece = s[i:i + 3].strip()
            if piece in ('', '+', '-'):
                continue
            vals.append(int(piece))
        return vals

    u = chunks(u_str)
    v = chunks(v_str)
    return u, v


def parse_file(path, zone_name):
    with open(path, 'r', encoding='latin-1') as fh:
        raw = [l for l in fh]
    # premiere ligne non vide = en-tete (port de reference)
    idx = 0
    while idx < len(raw) and raw[idx].strip() == '':
        idx += 1
    header = raw[idx].strip()
    idx += 1
    ref_is_bm = header.upper().endswith('.BM')
    port = re.sub(r'\.BM$', '', header, flags=re.IGNORECASE).strip()

    points = []
    lines = raw[idx:]
    i = 0
    n = len(lines)
    while i < n:
        if lines[i].strip() == '':
            i += 1
            continue
        pos = lines[i]
        # une position commence par un espace/signe puis des chiffres et contient
        # deux tokens numeriques, et ne contient pas de '*'
        if '*' in pos:
            i += 1
            continue
        toks = pos.split()
        if len(toks) < 2:
            i += 1
            continue
        try:
            lat = parse_coord(toks[0])
            lon = parse_coord(toks[1])
        except ValueError:
            i += 1
            continue
        # les deux lignes suivantes = vive-eau puis morte-eau
        if i + 2 >= n:
            break
        u_s, v_s = parse_current_line(lines[i + 1])  # vive-eau (spring)
        u_n, v_n = parse_current_line(lines[i + 2])  # morte-eau (neap)
        if not (len(u_s) == len(v_s) == len(u_n) == len(v_n) == 13):
            raise ValueError(
                "%s: point %s a un nombre de composantes inattendu "
                "(u_s=%d v_s=%d u_n=%d v_n=%d)"
                % (zone_name, toks, len(u_s), len(v_s), len(u_n), len(v_n)))
        points.append({
            'lat': round(lat, 5),
            'lon': round(lon, 5),
            'zone': zone_name,
            # dixiemes de noeud -> noeuds
            'spring': {
                'u': [round(x / 10.0, 2) for x in u_s],
                'v': [round(x / 10.0, 2) for x in v_s],
            },
            'neap': {
                'u': [round(x / 10.0, 2) for x in u_n],
                'v': [round(x / 10.0, 2) for x in v_n],
            },
        })
        i += 3
    return port, ref_is_bm, points


def main():
    if len(sys.argv) < 3:
        print("usage: convert_shom.py <dossier_zone_563> <sortie.json> "
              "[fichier1 fichier2 ...]", file=sys.stderr)
        sys.exit(1)
    src_dir = sys.argv[1]
    out_path = sys.argv[2]
    explicit = sys.argv[3:]

    if explicit:
        files = [os.path.join(src_dir, f) for f in explicit]
    else:
        files = sorted(
            os.path.join(src_dir, f) for f in os.listdir(src_dir)
            if f.endswith('_563') and os.path.isfile(os.path.join(src_dir, f))
        )

    all_points = []
    ports = set()
    ref_bm = set()
    per_zone = {}
    for path in files:
        zone = os.path.basename(path).replace('_563', '')
        port, is_bm, pts = parse_file(path, zone)
        ports.add(port)
        ref_bm.add(is_bm)
        per_zone[zone] = len(pts)
        all_points.extend(pts)
        print("  %-20s %4d points (ref: %s %s)"
              % (zone, len(pts), port, 'BM' if is_bm else 'PM'), file=sys.stderr)

    if len(ref_bm) != 1:
        print("ATTENTION: reference de maree heterogene entre fichiers !",
              file=sys.stderr)
    reference = 'BM' if (ref_bm and all(ref_bm)) else 'PM'

    out = {
        'meta': {
            'source': 'SHOM - Les courants de maree des cotes de France '
                      '(Manche/Atlantique), edition 2005. Atlas 563 '
                      'Bretagne-Nord (des Heaux-de-Brehat a la pointe de '
                      'Pontusval).',
            'reference_port': sorted(ports)[0] if len(ports) == 1
                              else sorted(ports),
            'tide_reference': reference,
            'hours': HOURS,
            'unit': 'knots',
            'convention': "u = composante vers l'Est, v = composante vers le "
                          "Nord (noeuds). Angle geographique calcule cote client.",
            'spring_coef': 95,
            'neap_coef': 45,
            'points_by_zone': per_zone,
            'point_count': len(all_points),
            'note': "Les valeurs de vive-eau (coef 95) et morte-eau (coef 45) "
                    "sont fournies telles quelles par le SHOM. Toute valeur "
                    "pour un coefficient intermediaire est une interpolation "
                    "lineaire effectuee cote client (documentee dans le code).",
        },
        'points': all_points,
    }
    with open(out_path, 'w', encoding='utf-8') as fh:
        json.dump(out, fh, ensure_ascii=False, separators=(',', ':'))
    print("Ecrit %s : %d points, reference %s de %s"
          % (out_path, len(all_points), reference,
             out['meta']['reference_port']), file=sys.stderr)


if __name__ == '__main__':
    main()
