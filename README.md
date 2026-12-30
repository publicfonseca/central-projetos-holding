# Central de Projetos (holding)

Site estático publicado no Netlify. Dados no Supabase (projeto central-projetos-holding, região sa-east-1).

- `index.html`: interface do sistema.
- `supabase-shim.js`: ligação com o Supabase (dados, login por e-mail e anexos).
- `_redirects`: encaminha `/_blob/*` para o bucket `anexos` (privado: o sistema abre os anexos com link temporário, em `supabase-shim.js`).

Acesso: login por link enviado ao e-mail. Cadastro público deve estar desativado no painel do Supabase.
