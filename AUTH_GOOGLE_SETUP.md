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

- **Site URL** : l’URL publique de ton application, par exemple `https://ton-site.fr/pop/`.
- **Redirect URLs** : ajoute la même URL, plus une URL locale pour les tests :

```text
https://ton-site.fr/pop/
http://localhost:8000/pop/
```

Si tu ouvres le fichier directement en `file://`, Google ne fonctionnera pas : sers le dossier avec un serveur local (par exemple `python -m http.server 8000`).

## 4. Tester

1. Ouvre la page « Connexion ».
2. Déplie « Créer un compte Supabase ».
3. Choisis **Pèlerin** ou **Administrateur**.
4. Clique sur **🔵 Google** pour le compte pèlerin. Pour le premier administrateur, choisis **Compte administrateur** et utilise l'adresse Google configurée dans Supabase.
5. Après le retour de Google :
   - un pèlerin arrive dans son espace ;
   - un administrateur arrive sur le tableau de bord.

## Ouvrir les inscriptions

1. Connecte-toi avec un compte administrateur.
2. Dans **Gestion → Réglages**, choisis le pèlerinage, l’année et les paramètres de l’édition.
3. Enregistre puis clique sur **Envoyer les données locales** pour publier ces réglages dans Supabase.
4. Les pèlerins doivent créer leur compte et se connecter avant d’accéder au formulaire. Celui-ci n’affiche que l’édition publiée; les liens de configuration partagés ne peuvent pas en choisir une autre.

## Affecter les responsables

1. La personne crée d’abord son compte pèlerin avec son adresse e-mail habituelle.
2. Un administrateur actif ouvre **Gestion → Équipe**.
3. Il attribue le rôle **Responsable paroissial**, choisit la paroisse, puis enregistre.
4. Les accès et le périmètre restent contrôlés par les politiques RLS Supabase. L’administrateur ne peut pas retirer son propre accès depuis cette page.

## Dépannage

- **« provider is not enabled »** : Google n’est pas activé dans Supabase ou les clés sont incorrectes.
- **« redirect URL not allowed »** : l’URL exacte de ton application n’est pas dans *Redirect URLs*.
- **Connexion réussie mais écran bloqué** : le profil n’a pas été créé. Vérifie que `supabase-auth-google-roles.sql` a bien été exécuté et que la fonction `public.claim_auth_role` existe.
- **Données invisibles chez un pèlerin** : vérifie que l’inscription a été enregistrée alors que le compte pèlerin était connecté, afin que `pilgrims.user_id` soit renseigné.


## Sécurité des rôles

- Ne réactive pas `allow_self_admin` : l'inscription libre d'administrateurs donnerait les mêmes droits à n'importe quel visiteur.
- L'adresse Google autorisée est vérifiée côté serveur et ne peut créer qu'un premier administrateur.
- Les autres inscriptions Google restent pèlerins jusqu’à ce qu’un administrateur actif leur attribue explicitement un rôle dans **Gestion → Équipe**.
- La contre-passation des reçus conserve l’écriture d’origine et ajoute une écriture liée; applique `supabase-security.sql` pour ajouter la contrainte empêchant plusieurs contre-passations du même reçu.
