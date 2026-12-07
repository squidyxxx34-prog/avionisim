# ✈️ AVIONISIM

Simulateur de vol web **6 degrés de liberté**, jouable sur mobile et PC, sans installation (Three.js, zéro build).

**▶ Jouer : https://squidyxxx34-prog.github.io/avionisim/**

## Avions (specs réelles)
| Avion | Type | Moteur(s) |
|---|---|---|
| Cessna 172S Skyhawk | Piston, train fixe | Lycoming IO-360 180 ch |
| Diamond DA40 NG | Piston, empennage en T | Austro AE300 168 ch |
| Cirrus SR22T G7 | Piston turbo, **parachute CAPS** | TSIO-550 315 ch |
| Extra 330LX | Voltige, train classique, ±10 G | AEIO-580 315 ch |
| Pilatus PC-12 NGX | Turboprop monomoteur | PT6E-67XP 1 200 shp |
| Beechcraft King Air 350i | Bi-turboprop | 2× PT6A-60A |
| Cirrus SF50 Vision Jet | Jet monomoteur, empennage en V, **CAPS** | FJ33-5A |
| Cessna Citation CJ4 | Jet d'affaires | 2× FJ44-4A |
| Airbus A220-300 | Airliner **fly-by-wire** | 2× PW1500G |
| Airbus A320neo | Airliner **fly-by-wire** | 2× LEAP-1A |
| Boeing 737-800 | Airliner commandes classiques | 2× CFM56-7B |
| Airbus A350-900 | Long-courrier **fly-by-wire** | 2× Trent XWB-84 |
| Airbus A380-800 | Long-courrier 4 moteurs | 4× Trent 970 |

Masse, surface alaire, envergure, poussée/puissance, Vne/Vmo/Mmo, plafond, vitesses Vr/Vref et volets proviennent des données constructeur.

## Monde réel continu
- **Relief réel** (tuiles d'élévation Terrarium / AWS Open Data) et **imagerie satellite** (Sentinel-2 cloudless 2020, EOX) chargés par tuiles **autour de l'avion** : on peut voler n'importe où, la zone (64 km détaillés + 200 km basse résolution) se recharge en vol avec origine flottante
- Imagerie haute résolution autour des aéroports proches, mer détectée, forêts placées sur les bois de l'imagerie
- 55 **vrais aéroports** (OurAirports) — Paris CDG/Orly, Nice, Montpellier, **Courchevel** (piste en pente), Londres, Amsterdam, Zurich, Innsbruck, Madère, Gibraltar, **Saint-Martin**, JFK, Haneda, Hong Kong, **Paro**, Queenstown…
- **Pistes toujours justes partout** : une surface unique par aéroport (plan ajusté sur le relief réel le long de toutes les pistes), pistes drapées exactement sur le sol → pistes qui se croisent (Orly, CDG…) cohérentes, alignées sur l'imagerie
- Taxiways, parkings, terminaux, hangars réels depuis OpenStreetMap (chargés en approchant), textures asphalte / béton / façades
- PAPI, rampes d'approche, ILS virtuel sur chaque seuil

## Trajets entre aéroports
- Menu **Destination** : liste des **trajets possibles** pour l'avion choisi (autonomie réelle, longueur de piste minimale), distance et durée estimée ; les trajets impossibles sont grisés
- Carburant calculé pour la mission, niveau de croisière adapté à la distance, piste d'arrivée choisie face au vent
- **Pilote auto NAV** : LNAV/VNAV (descente 3:1 avec altitude de sécurité relief), capture LOC/GS, sortie volets et train, **arrondi, réduction, freinage et reverse automatiques**
- **Accélération du temps** ×2 à ×16 (⏩ / X) en croisière sous pilote auto
- Bandeau de navigation (cap, distance, ETA, phase) et index magenta sur le PFD

## Modèles 3D
Fuselage profilé avec **livrée texturée** (hublots, portes, pare-brise, titres, immatriculation), ailes à **profil NACA** avec cassure, winglets/sharklets, carénages de rails de volets, **nacelles avec soufflante animée** et cône d'éjection, hélices à pales vrillées, **trains articulés** (rentrée animée, bogies 4/6 roues, carénages de roues), feux de navigation / strobes / anticollision, gouvernes mobiles, parachute CAPS, matériaux PBR avec reflets du ciel et **ombres portées**.

## Multijoueur
Coche 🌐 dans le menu, choisis un pseudo (et un salon privé si tu veux). Tous les pilotes du même aéroport et du même salon se voient en direct : avions détaillés avec gouvernes, train, volets et hélices synchronisés, étiquette (pseudo, avion, niveau de vol, vitesse, distance), liste des pilotes et chat (Entrée / 💬).
Connexion **P2P WebRTC** directe entre navigateurs ([Trystero](https://github.com/dmotz/trystero), découverte via relais Nostr publics) : aucun serveur, aucun compte. État envoyé 8×/s, extrapolation + lissage côté réception. Debug même navigateur : `?mp=local`.

## Physique
- Corps rigide 6DOF (intégration 200 Hz), tenseur d'inertie dérivé de la masse et des dimensions
- Atmosphère ISA, conversion CAS ↔ TAS avec compressibilité, nombre de Mach
- Portance avec décrochage progressif (plaque plane au-delà), abattée aléatoire, autorotation / vrille
- Traînée parasite + induite (Oswald), effet de sol, traînée d'onde transsonique, train, volets, aérofreins
- Dérivées de stabilité (Cmα, Cmq, Clβ, Clp, Cnβ, Cnr…) et efficacité des gouvernes
- Moteurs : piston atmo/turbo, turboprop flat-rated, réacteurs avec perte de poussée en altitude et inertie de N1, inverseurs, consommation carburant (masse variable)
- Effets hélice : couple + souffle/facteur P
- Train oléopneumatique, roulette de nez/queue orientable, freins, friction piste/herbe, tail strike, atterrissage sur le ventre
- Vent avec gradient + turbulence, crash (impact, facteur de charge, survitesse, amerrissage)
- Airbus : loi normale (taux de roulis, maintien d'assiette, protections incidence/inclinaison, alpha floor)
- Pilote auto HDG/ALT + auto-manette, amortisseur de lacet, parachute CAPS sur Cirrus

## Interface
- Vues : poursuite, cockpit (PFD + moteurs), orbite, tour, passage
- PFD : horizon, bandes vitesse/altitude, VSI, cap, vecteur vitesse, ILS virtuel, radio-altimètre
- Alertes STALL, OVERSPEED, PULL UP, SINK RATE, BANK ANGLE, train ; annonces radio-altimètre (airliners)
- Note de l'atterrissage (ft/min, G)

## Commandes
**Clavier** : ↑↓/W S tangage · ←→/A D roulis · Q E palonnier · Shift/Ctrl ou +/− gaz (0-9) · F/Y volets · G train · B/Espace freins · [ ] trim · N aérofreins · T reverse · H AP · K CAPS · C vue · P pause · R reset · M son  
**Mobile** : joystick gauche, gaz à droite, palonnier en bas, boutons ; inclinaison optionnelle. **Manette** supportée.

## Crédits données
Relief : Mapzen Terrarium / AWS Open Data · Imagerie : Sentinel-2 cloudless 2020 © EOX IT Services GmbH (données Copernicus modifiées, CC BY-NC-SA 4.0) · Aéroports : OurAirports (domaine public) · Bâtiments : © contributeurs OpenStreetMap (ODbL)

## Lancer en local
```bash
python3 -m http.server 8000   # puis http://localhost:8000
```
