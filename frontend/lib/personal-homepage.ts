// Standalone document. No TDF scripts, analytics, login or storage access.
export const personalHomepage = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Data with Pranjal | Data engineering</title>
  <meta name="description" content="Data engineering videos by Pranjal and hands-on practice with The Data Foundry.">
  <link rel="canonical" href="https://datawithpranjal.com/">
  <script>
    // Fragments never reach the server. Keep old home bookmarks on their
    // original site. Never forward URL data, sessions or drafts to another host.
    if (location.pathname === "/" && location.hash && !location.search) {
      location.replace("/?tdf=1" + location.hash);
    }
  </script>
  <style>
    *{box-sizing:border-box}
    body{margin:0;color:#152e31;background:#f8f6ee;font:17px/1.55 system-ui,sans-serif}
    .wrap{max-width:1200px;width:90%;margin:auto}
    header,footer,.brand,.action,.actions{display:flex;align-items:center}
    header,footer{justify-content:space-between;gap:1em;flex-wrap:wrap;padding:24px 0}
    header{border-bottom:1px solid #c7cfca}
    .brand{font-weight:750;letter-spacing:-.04em;font-size:21px;gap:10px}
    .mark{width:29px;height:29px;background:linear-gradient(90deg,#165d57 0 22%,transparent 22% 39%,#165d57 39% 61%,transparent 61% 78%,#165d57 78%);transform:skew(-16deg);margin:0 4px}
    a{color:#135c55;font-weight:680;text-underline-offset:5px}
    a:hover{color:#923902}
    a:focus-visible{outline:3px solid #ad4000;outline-offset:6px}
    main{display:grid;grid-template-columns:1.2fr 1fr;gap:4%;align-items:center;padding:clamp(40px,6vw,86px) 0}
    h1{font:normal clamp(58px,7.5vw,100px)/.99 Georgia,serif;letter-spacing:-.06em;margin:16px 0 22px}
    h1 em{color:#14675f}
    p{margin:0}
    .label{font-size:12px;text-transform:uppercase;letter-spacing:.17em;font-weight:750;color:#47605c}
    .intro{font-size:clamp(17px,1.65vw,21px);max-width:28em;color:#3a5251}
    .actions{margin-top:30px;gap:20px 26px;flex-wrap:wrap}
    .action{justify-content:center;text-decoration:none;background:#153f3e;color:white;border-radius:10px;padding:14px 20px;gap:10px}
    .action:hover{background:#14675f;color:white}
    .portrait{background:#f2af69;border-radius:52% 52% 16px 16px;overflow:hidden;aspect-ratio:1/1.04;display:flex;align-items:flex-end}
    img{display:block;width:100%;height:auto}
    footer{border-top:1px solid #c7cfca;font-size:15px}
    footer p{max-width:42em}
    @media(max-width:800px){
      main{display:flex;flex-direction:column;gap:34px;align-items:flex-start;padding:34px 0}
      .portrait{width:min(100%,360px);align-self:center}
      header{font-size:14px;padding:16px 0;gap:12px}
      .brand{font-size:18px}
      .mark{width:23px;height:23px}
      h1{font-size:clamp(48px,12.4vw,78px)}
      .actions{margin-top:22px;gap:16px 22px}
    }
  </style>
</head>
<body>
  <header class="wrap">
    <div class="brand"><span aria-hidden="true" class="mark"></span>Data with Pranjal</div>
    <a href="/?tdf=1">Continue on TDF <span aria-hidden="true">→</span></a>
  </header>
  <main class="wrap">
    <div>
      <p class="label">Senior Data Engineer &amp; creator</p>
      <h1>Data engineering<br><em>in practice.</em></h1>
      <p class="intro">Learn with Pranjal, from writing your first SQL query to tracking down a missing payment in a production report.</p>
      <div class="actions">
        <a class="action" href="https://www.youtube.com/channel/UCUTDd3ieNmKDtHu4VJAsNZA"><svg width="20" height="16" viewBox="0 0 20 16" aria-hidden="true"><rect y="1" width="20" height="14" rx="4" fill="white"/><path d="M8 5l5 3-5 3z" fill="#153f3e"/></svg>Watch on YouTube</a>
        <a href="https://thedatafoundry.in/">Explore The Data Foundry <span aria-hidden="true">↗</span></a>
      </div>
    </div>
    <div class="portrait"><img src="/pranjal.png" width="1374" height="1310" alt="Pranjal"></div>
  </main>
  <footer class="wrap">
    <p>Started a TDF exercise here? Open your original workspace in this browser to find local drafts.</p>
    <a href="/labs">Open saved practice <span aria-hidden="true">→</span></a>
  </footer>
</body>
</html>`;
