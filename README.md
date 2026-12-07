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

## Vrais aéroports
55 aéroports réels (données pistes OurAirports : coordonnées des seuils, cap vrai, longueur, largeur, élévation) — Paris CDG/Orly, Nice, Marseille, Lyon, Toulouse, Montpellier, **Courchevel** (piste en pente), Londres, Amsterdam, Francfort, Zurich, Genève, Innsbruck, Madère, Gibraltar, **Saint-Martin**, JFK, LAX, SFO, Haneda, Hong Kong, Dubaï, Sydney, **Paro**, Queenstown…
- **Relief réel** chargé à la volée (tuiles d'élévation Terrarium / AWS Open Data) sur 64 km + anneau basse résolution sur 200 km, mer détectée automatiquement
- **Taxiways, parkings, terminaux, hangars et tour réels** depuis OpenStreetMap (Overpass API) quand disponible, aéroport générique sinon
- Pistes texturées avec vrais identifiants (08L/26R…), seuils, zones de toucher, PAPI 4 feux et rampes d'approche, ILS virtuel sur chaque seuil
- Relief procédural de secours hors ligne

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

## Lancer en local
```bash
python3 -m http.server 8000   # puis http://localhost:8000
```
