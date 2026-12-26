# Connexion Google + rôles Pèlerin / Administrateur

## Ce qui a été ajouté

- Bouton **🔵 Continuer avec Google** sur la page « Espace responsable ».
- Formulaire d’inscription avec choix du rôle :
  - **Pèlerin** : inscription + suivi de ses propres données.
  - **Administrateur** : création du premier compte avec Google pour l’adresse autorisée côté serveur.
- Connexion e-mail/mot de passe conservée.
- Profil Supabase `staff_profiles` enrichi du rôle `pelerin`.
- Lien entre un compte Auth et ses inscriptions (`pilgrims.user_id`).
- RLS : un pèlerin ne peut lire que ses inscriptions et ses paiements.
- Page « Mes inscriptions » dans le menu du pèlerin connecté.
- Les inscriptions Google ordinaires restent des comptes pèlerins.
- Un compte pèlerin actif est requis avant de pouvoir ouvrir et envoyer le formulaire d’inscription.
- Le formulaire utilise uniquement le pèlerinage et l’édition publiés par l’administrateur; aucune édition publiée signifie aucune inscription possible.
- Le compte administrateur donne accès au tableau de bord, à la gestion des comptes responsables CEB et à l’ouverture/fermeture des inscriptions du pèlerinage publié.
- Aucun code d’invitation n'est demandé pour créer le premier administrateur. Les comptes privilégiés ne sont pas ouverts à l'inscription publique.

## 1. Exécuter la migration SQL

Dans **Supabase → SQL Editor**, exécute dans cet ordre :

1. `supabase.sql`
2. `supabase-security.sql`
3. `supabase-auth-google-roles.sql`
4. **`supabase-auth-secure-roles.sql`**

La migration sécurisée ajoute la création atomique du premier administrateur, réservée à la fonction serveur.

## Créer le premier administrateur

1. Dans **Supabase → Edge Functions → Secrets**, définis `INITIAL_ADMIN_GOOGLE_EMAIL` avec l'adresse exacte du compte Google qui sera le premier administrateur. Supprime `INITIAL_ADMIN_SETUP_TOKEN` s'il avait été configuré auparavant.
2. Après avoir exécuté les migrations ci-dessus, connecte-toi au CLI puis déploie avec `supabase functions deploy admin-invite-redeem --project-ref ahlucuqusclmvizncdkn`. Le `config.toml` désactive la vérification JWT du gateway pour laisser passer le pré-vol CORS `OPTIONS`; la fonction vérifie elle-même le jeton sur les requêtes POST. Le nom de fonction est historique : le code ne traite plus les invitations.
3. Dans l'application, choisis **Compte administrateur**, puis **Créer le compte administrateur avec Google** et utilise cette adresse.
4. La création est refusée dès qu'un administrateur actif existe. Les autres comptes Google ne reçoivent jamais le rôle admin automatiquement.

## 2. Configurer Google dans Supabase

1. Allez sur <https://console.cloud.google.com/apis/credentials>.
2. Créez un **ID client OAuth** de type **Application Web**.
3. Dans **URI de redirection autorisés**, ajoutez :

```text
https://ahlucuqusclmvizncdkn.supabase.co/auth/v1/callback
```

4. Copiez l’**ID client** et le **secret client**.
5. Dans **Supabase → Authentication → Providers → Google** :
   - activez Google ;
   - collez l’ID client et le secret ;
   - enregistrez.

## 3. Autoriser l’URL de ton application

Dans **Supabase → Authentication → URL Configuration** :

- **Site URL** : l’URL publique de ton application, par exemple `https://ton-site.fr/`.
- **Redirect URLs** : ajoute l’URL publique `/connexion` utilisée après le retour de Google, ainsi qu’une URL locale pour les tests :

```text
https://ton-site.fr/connexion
http://127.0.0.1:5173/connexion
http://localhost:5173/connexion
http://localhost/digitale/
```

Si tu ouvres le fichier directement en `file://`, Google ne fonctionnera pas : sers le dossier avec un serveur local. Pour l'adresse locale actuelle `http://pelerinage/digitale/`, l'application redirige automatiquement vers `http://localhost/digitale/`; cette dernière adresse doit être autorisée dans *Redirect URLs*.

## 4. Tester

1. Ouvre la page « Connexion ».
2. Déplie « Créer un compte Supabase ».
3. Choisis **Pèlerin** ou **Administrateur**.
4. Clique sur **🔵 Google** pour le compte pèlerin. Pour le premier administrateur, choisis **Compte administrateur** et utilise l'adresse Google configurée dans Supabase.
5. Après le retour de Google :
   - un pèlerin arrive dans son espace ;
   - un administrateur arrive sur le tableau de bord.

## Gérer les responsables CEB

1. La personne crée d’abord son compte pèlerin avec son adresse e-mail habituelle.
2. Un administrateur actif ouvre le menu **Comptes et accès** ou **Invitations CEB**.
3. Il crée une invitation liée à la CEB concernée; le responsable accepte ensuite le code pour activer son compte.
4. Depuis la page **Comptes et accès**, l’administrateur peut consulter les profils, gérer les rôles et les accès, et retirer les affectations CEB. Le rôle responsable CEB reste attribué uniquement par invitation.
5. Le menu latéral administrateur donne accès aux inscriptions, paiements et clôture de caisse, comptes et invitations, structures, statistiques, transport, exports et badges, échanges et sauvegarde, journal d’audit, disponibilité des pèlerinages, tarifs et réglages.
6. La sauvegarde complète est un fichier JSON local qui contient des données personnelles; conservez-le dans un emplacement sécurisé. Sa restauration remplace les données locales du navigateur, mais ne modifie pas directement Supabase.
7. La page de disponibilité permet de choisir et publier une édition déjà configurée, puis d’ouvrir ou fermer ses inscriptions. Pour qu’un autre pèlerinage ou une autre année soit sélectionnable, configurez d’abord son édition avec ses dates et tarifs.

## Dépannage

- **« provider is not enabled »** : Google n’est pas activé dans Supabase ou les clés sont incorrectes.
- **« redirect URL not allowed »** : ajoute l’URL complète de retour (`https://ton-site.fr/connexion`) dans *Redirect URLs*.
- **Erreur 503 sur `admin-invite-redeem`** : configure le secret `INITIAL_ADMIN_GOOGLE_EMAIL` avec l’adresse Google autorisée dans **Supabase → Edge Functions → Secrets**, puis vérifie que la fonction est déployée. Le code HTTP 503 est renvoyé quand ce secret est absent.
- **Connexion réussie mais écran bloqué** : le profil n’a pas été créé. Vérifie que `supabase-auth-google-roles.sql` a bien été exécuté et que la fonction `public.claim_auth_role` existe.
- **Données invisibles chez un pèlerin** : vérifie que l’inscription a été enregistrée alors que le compte pèlerin était connecté, afin que `pilgrims.user_id` soit renseigné.


## Sécurité des rôles

- Ne réactive pas `allow_self_admin` : l'inscription libre d'administrateurs donnerait les mêmes droits à n'importe quel visiteur.
- L'adresse Google autorisée est vérifiée côté serveur et ne peut créer qu'un premier administrateur.
- Les autres inscriptions Google restent des comptes pèlerins. Le rôle responsable CEB s’obtient uniquement en acceptant une invitation créée par un administrateur actif.
- La contre-passation des reçus conserve l’écriture d’origine et ajoute une écriture liée; applique `supabase-security.sql` pour ajouter la contrainte empêchant plusieurs contre-passations du même reçu.
