// SPDX-License-Identifier: GPL-3.0-or-later
// Every text shown by YomiDesktop, in English (default) and Italian.
// Loaded by the windows (window.I18N) and by the main process (require).
(function(root){
'use strict';
const strings={
en:{
  // Main window
  'loading':'Loading dictionaries…','loading.import':'Installing your dictionaries…',
  'switch.title':'Turn YomiDesktop on or off','on':'On','paused':'Paused',
  'hero':'Point at a word and press','hero.sub':'The popup appears next to the word. Press the key again or Esc to close it.','key.title':'Change key','key.menu':'Key:','key.other':'Other…',
  'key.capture':'Press the key or the mouse side button you want to use. Better a key that doesn’t type letters, like F2. <kbd>Esc</kbd> cancels.',
  'mouse.middle':'Middle click','mouse.back':'Mouse 4','mouse.forward':'Mouse 5',
  'perm.title':'macOS permissions','perm.accessibility':'Accessibility','perm.accessibilityWhy':'Needed: reads the text under the pointer and notices your key.','perm.screen':'Screen Recording','perm.screenWhy':'For images, video and games (OCR). Nothing is saved or sent.','perm.allow':'Allow…','perm.allowed':'Allowed','perm.hint':'Click Allow, turn on YomiDesktop in the list that opens, then come back to this window. macOS may ask to reopen YomiDesktop.','perm.done':'Both permissions are on.',
  'options':'All options…','ocr.title':'Also read images (OCR)','ocr.preparing':'Preparing OCR…',
  'dict.title':'Dictionaries','dict.loading':'Loading your dictionaries…','dict.count':'{n} active','dict.none':'No dictionaries yet. Add them in All options → Dictionaries, or run Guided setup.','dict.broken':'{names} didn’t finish installing, so some words may be missing.','dict.repair':'Install again','import.title':'Import from Yomitan in your browser','import.step1':'In your browser, open Yomitan → Settings → Backup.','import.step2':'Click “Export Settings”. For all your dictionaries too, click “Export Dictionary Collection” (large file, takes a while).','import.step3':'Open the import page here and use “Import Settings” and “Import Dictionary Collection” with those files.','import.open':'Open import page','dict.repairing':'Installing {name}… Keep this window open.','dict.show':'Show dictionaries',
  'anki.about':'Word, reading, sentence, audio and frequency. You write the meaning yourself in Anki.','anki.configure':'Set up AnkiConnect',
  'anki.server':'Address','anki.deck':'Deck','anki.key':'API key, if set','anki.test':'Test connection','anki.prepare':'Prepare cards',
  'anki.connecting':'Connecting…','anki.answers':'AnkiConnect answers.','anki.ready':'Deck and note type ready. Use the + button in the popup to add words.',
  'autostart':'Start with Windows','autostart.mac':'Open at login','wizard':'Guided setup','language':'Language',
  'promo':'Review Japanese grammar with Pera Pera, for Android','promo.title':'Opens Google Play. From the author of YomiDesktop',
  'note.close':'Closing this window keeps the dictionary running.',
  'note.ocr':'Text is read directly when the app allows it. Otherwise OCR reads the Japanese on screen, in images and chat apps too. Blurry characters can come out wrong.',
  // Status (main process)
  'phase.start':'Starting…','phase.startFailed':'YomiDesktop couldn’t start. Quit it and open it again.','phase.ready':'Ready. Point at a word and press {key}','phase.restart':'Restarting the panel…',
  'phase.failed':'Lookup failed. Try again with {key}.','phase.installing':'Installing dictionaries… lookups resume when it’s done.','phase.noReader':'Windows text reading not available','phase.noReaderMac':'Text reading couldn’t start. Download YomiDesktop again and replace this copy.',
  'phase.noText':'No text recognized at this point.','phase.noDirect':'{source}: direct reading not available. You can turn on OCR.','phase.noDirectMac':'{source}: can’t read text directly.','status.turnOnOcr':'Turn on OCR',
  'ocr.ready':'Japanese, read on this computer','ocr.unavailable':'Japanese OCR not available','ocr.off':'OCR off',
  'anki.prepared':'Cards ready','anki.todo':'Not connected','anki.connected':'Connected','anki.notConnected':'Not connected','anki.connectedReady':'Connected, cards ready',
  'anki.openHint':'Open Anki and check AnkiConnect. ','anki.badDeck':'Invalid deck name','anki.version':'AnkiConnect version 6 is required.',
  'anki.missingModel':'Anki is missing the note type "{model}" used by Yomitan on Firefox.','anki.otherFields':'The note type "{model}" in Anki has different fields than expected.',
  'anki.notes':'Frequency {frequency-harmonic-rank} · Source: {document-title}','anki.template':'Recognition',
  'tray.tip':'YomiDesktop · {key} to look up','tray.paused':'YomiDesktop · Paused','tray.open':'Open YomiDesktop','tray.off':'Turn off','tray.on':'Turn on','tray.quit':'Quit',
  'tray.state.ax':'Accessibility is off','tray.state.screen':'OCR needs Screen Recording','tray.state.paused':'Paused','tray.state.installing':'Installing dictionaries…','tray.state.starting':'Starting YomiDesktop…','tray.state.error':'YomiDesktop didn’t start','tray.state.ready':'Press {key} on a word to look up',
  'tray.allowAx':'Allow Accessibility…','tray.allowScreen':'Allow Screen Recording…','tray.pause':'Pause YomiDesktop','tray.resume':'Resume YomiDesktop','tray.ocr':'Read Images (OCR)','tray.login':'Open at Login','tray.settings':'Settings…','tray.quitApp':'Quit YomiDesktop',
  // Hints at the pointer
  'hint.noDirect':'Can’t read text here. Turn on Read Images (OCR) in the menu bar.','hint.screen':'Allow Screen Recording in the menu bar to read images.','hint.installing':'Dictionaries are still installing.',
  'window.options':'YomiDesktop options','manual':'Manual lookup',
  'err.engine':'The Yomitan engine is not responding.','err.noEngine':'Engine not available','err.unauthorized':'Request not allowed','err.badKey':'Invalid key',
  'err.starting':'The engine is still starting. Try again in a few seconds.','err.command':'Unsupported command',
  'popup.ocr':'Text recognized locally from the screen',
  // Setup wizard
  'setup.title':'YomiDesktop setup','bimport.title':'Already use Yomitan in your browser?','bimport.option':'{browser} ({profile}, {size} MB)','bimport.copy':'Copy dictionaries and settings','bimport.note':'All its dictionaries and settings, including Anki (and its AnkiConnect key). {browser} can stay open. YomiDesktop restarts; its current dictionaries are kept as a backup.','bimport.noteNoSettings':'All its dictionaries (this profile has no saved settings). {browser} can stay open. YomiDesktop restarts; its current dictionaries are kept as a backup.','bimport.copying':'Copying… keep this window open.','bimport.restarting':'Copied. YomiDesktop is restarting…','bimport.done':'Copied from {browser} ({profile}): {n} dictionaries and your settings.','bimport.doneNoSettings':'Copied from {browser} ({profile}): {n} dictionaries (your settings were kept).','err.browserCopy':'A copy from a browser is waiting for YomiDesktop to restart. Try again after the restart.','bimport.err.recover':'YomiDesktop could not finish copying from the browser. Your data is kept in {folder}. Check that the disk has free space, then start YomiDesktop again.','bimport.restored':'The copy from {browser} ({profile}) could not be used, so your previous dictionaries were put back.','bimport.err.no-space':'Not enough free disk space for the copy.','bimport.err.changed':'{browser} kept changing these files during the copy (is it installing a dictionary?). Try again in a minute, or quit it first.','bimport.err.busy':'Dictionaries are being installed. Try again when that is done.','bimport.err.failed':'The copy did not work. Nothing was changed.','setup.close':'Close setup','setup.ctrlMacNote':'Control+click is a right-click','setup.sub':'Guided setup','setup.s1':'Key','setup.s2':'Dictionaries','setup.s3':'Anki','setup.s4':'Done',
  'setup.welcomeH':'Look up Japanese in any app',
  'setup.welcomeP1':'Point at a Japanese word in any app, press the key and its dictionary entry appears. Works on videos, games, visual novels, chats and images.',
  'setup.welcomeP2':'If you don’t want to change anything, just press <b>Next</b>: the recommended choices are already selected.','setup.welcomeP2.mac':'Turn on Accessibility below, then press <b>Next</b>. Everything else is already set.','setup.donePerm':'Accessibility is still off, so lookups won’t work yet. Allow it here:','perm.first':'Allow Accessibility below first. Until then, pressing the key does nothing.',
  'setup.installApp':'Install YomiDesktop on this PC (recommended)','setup.installWhy':'It gets a Start menu shortcut and appears in Windows Apps, so you can uninstall it like any other program. Nothing is downloaded.',
  'setup.installDesktop':'Desktop shortcut','setup.installing':'Installing… {pct}%','setup.installRestart':'Installed. YomiDesktop is restarting…','setup.installFail':'Installation failed: ',
  'setup.installedNote':'Installed. You can delete the ZIP and the folder you extracted.',
  'setup.keyH':'Which key do you want to use?','setup.keyP':'Point at the word, press the key and the popup appears.',
  'setup.recommended':'Recommended','setup.altNote':'Opens menus in some apps',
  'setup.dictH':'Which dictionaries do you want?','setup.dictP':'The selected ones are recommended. They are downloaded from their official sites.',
  'setup.dictWait':'Starting the dictionary engine…','setup.infoFail':'YomiDesktop isn’t responding yet. Wait a moment, then press Next again.','setup.dictPick':'Untick the ones you don’t want. Installing takes 5–15 minutes; keep this window open.','setup.dictAll':'You already have all the recommended dictionaries.',
  'setup.dictHave':'Already installed','setup.dictOk':'Installed','setup.dictFail':'Failed','setup.dontClose':'Don’t close the window',
  'setup.dictSomeFailed':'{n} not installed (check your connection). Press again to retry, or go ahead.','setup.dictDone':'Dictionaries installed.','setup.dictDownloading':'Downloading {title} ({i} of {n})…','setup.dictProgress':'Installing {title} ({i} of {n})…',
  'setup.ankiH':'Do you want to make Anki cards?','setup.ankiP':'With one click in the popup the word becomes a card, with reading, sentence and audio.',
  'setup.anki1':'<b>Install and open Anki.</b>','setup.ankiDownload':'Download Anki',
  'setup.anki2':'<b>Add AnkiConnect.</b> In Anki open Tools → Add-ons → Get Add-ons and paste this code:','setup.copy':'Copy','setup.copied':'Copied','setup.copyFail':'Select it and copy it','setup.anki2b':'Then close and reopen Anki.',
  'setup.anki3':'<b>Check the connection.</b>','setup.check':'Check','setup.checking':'Checking…','setup.ankiOk':'Anki is connected','setup.ankiNo':'Anki doesn’t answer. Check that it is open and AnkiConnect is installed.',
  'setup.deck':'Deck name','setup.meaning':'Write the meaning on the card already (otherwise you write it)',
  'setup.preparing':'Preparing…','setup.ankiFirst':'First connect Anki (steps 1-3), or press Skip.','setup.deckReady':'Deck "{deck}" is ready. In the popup, press + to make a card.',
  'setup.doneH':'All set','setup.doneHPerm':'Almost done','setup.doneP1':'Open a video, a game or a chat in Japanese. Point at a word and press <kbd id="final-key">Shift</kbd>.',
  'setup.doneP2':'Press the key again, <kbd>Esc</kbd> or click outside to close the popup.','setup.autostart':'Start YomiDesktop with Windows','setup.autostart.mac':'Open YomiDesktop at login','setup.redo':'You can run this setup again any time from the panel.',
  'setup.back':'Back','setup.skip':'Skip','setup.next':'Next','setup.install':'Install and continue','setup.prepare':'Prepare cards','setup.finish':'Finish',
  'setup.trySample':'Try a lookup in TextEdit',
  // Sample text opened from setup
  'sample.intro':'Point at a word below and press {key}. Esc closes the popup.','sample.lines':'今日はいい天気です。\n私は毎朝コーヒーを飲みます。\n駅の近くに新しい店があります。\n週末に友達と映画を見ました。\nこの本はとても面白いです。','sample.fallback':'Nothing appears? Click the YomiDesktop icon in the menu bar.',
  // Suggested dictionaries
  'kind.dictionary':'Dictionary','kind.names':'Names','kind.kanji':'Kanji','kind.frequency':'Frequency',
  'about.jitendex':'Japanese → English, complete and up to date','about.jmnedict':'Names of people, places and brands','about.kanjidic':'Meaning, readings and strokes of kanji',
  'about.bccwj':'How common it is in written language','about.jpdb':'How common it is in anime, novels and games','about.jiten':'General frequency from jiten.moe',
  'about.jiten-youtube':'How common it is in YouTube videos','about.jiten-drama':'How common it is in dramas',
},
it:{
  'loading':'Caricamento dei dizionari…','loading.import':'Installazione dei tuoi dizionari…',
  'switch.title':'Accendi o spegni YomiDesktop','on':'Attivo','paused':'In pausa',
  'hero':'Punta la parola e premi','hero.sub':'Il popup appare accanto alla parola. Premi di nuovo il tasto o Esc per chiuderlo.','key.title':'Cambia tasto','key.menu':'Tasto:','key.other':'Altro…',
  'key.capture':'Premi il tasto o il tasto laterale del mouse che vuoi usare. Meglio un tasto che non scrive, come F2. <kbd>Esc</kbd> annulla.',
  'mouse.middle':'Clic centrale','mouse.back':'Mouse 4','mouse.forward':'Mouse 5',
  'perm.title':'Permessi di macOS','perm.accessibility':'Accessibilità','perm.accessibilityWhy':'Necessario: legge il testo sotto il puntatore e riconosce il tuo tasto.','perm.screen':'Registrazione schermo','perm.screenWhy':'Per immagini, video e giochi (OCR). Niente viene salvato o inviato.','perm.allow':'Consenti…','perm.allowed':'Consentito','perm.hint':'Clicca Consenti, attiva YomiDesktop nell’elenco che si apre e torna a questa finestra. macOS potrebbe chiedere di riaprire YomiDesktop.','perm.done':'Entrambi i permessi sono attivi.',
  'options':'Tutte le opzioni…','ocr.title':'Leggi anche le immagini (OCR)','ocr.preparing':'Preparazione OCR…',
  'dict.title':'Dizionari','dict.loading':'Caricamento dei tuoi dizionari…','dict.count':'{n} attivi','dict.none':'Nessun dizionario. Aggiungili in Tutte le opzioni → Dizionari, o avvia la Configurazione guidata.','dict.broken':'L’installazione di {names} non è finita: alcune parole possono mancare.','dict.repair':'Installa di nuovo','import.title':'Importa da Yomitan nel browser','import.step1':'Nel browser apri Yomitan → Impostazioni → Backup.','import.step2':'Clicca “Export Settings”. Per avere anche tutti i dizionari, clicca “Export Dictionary Collection” (file grande, richiede tempo).','import.step3':'Apri qui la pagina di importazione e usa “Import Settings” e “Import Dictionary Collection” con quei file.','import.open':'Apri pagina di importazione','dict.repairing':'Installazione di {name}… Tieni aperta questa finestra.','dict.show':'Vedi dizionari',
  'anki.about':'Parola, lettura, frase, audio e frequenza. Il significato in italiano lo scrivi tu in Anki.','anki.configure':'Configura AnkiConnect',
  'anki.server':'Indirizzo','anki.deck':'Mazzo','anki.key':'Chiave API, se impostata','anki.test':'Verifica collegamento','anki.prepare':'Prepara le carte',
  'anki.connecting':'Collegamento…','anki.answers':'AnkiConnect risponde.','anki.ready':'Mazzo e modello pronti. Usa il pulsante + nel popup per aggiungere le parole.',
  'autostart':'Avvia con Windows','autostart.mac':'Apri al login','wizard':'Configurazione guidata','language':'Lingua',
  'promo':'Ripassa la grammatica giapponese con Pera Pera, per Android','promo.title':'Apre Google Play. Dall’autore di YomiDesktop',
  'note.close':'Chiudere questa finestra lascia il dizionario attivo.',
  'note.ocr':'Il testo si legge direttamente quando l’app lo permette. Altrimenti l’OCR legge il giapponese sullo schermo, anche nelle immagini e nelle chat. I caratteri poco nitidi possono uscire sbagliati.',
  'phase.start':'Avvio…','phase.startFailed':'YomiDesktop non è riuscito ad avviarsi. Esci e riaprilo.','phase.ready':'Pronto. Punta una parola e premi {key}','phase.restart':'Riavvio del pannello…',
  'phase.failed':'Ricerca non riuscita. Riprova con {key}.','phase.installing':'Installazione dei dizionari… le ricerche riprendono alla fine.','phase.noReader':'Lettura Windows non disponibile','phase.noReaderMac':'La lettura del testo non è partita. Scarica di nuovo YomiDesktop e sostituisci questa copia.',
  'phase.noText':'Nessun testo riconosciuto in questo punto.','phase.noDirect':'{source}: lettura diretta non disponibile. Puoi attivare l’OCR.','phase.noDirectMac':'{source}: il testo non si legge direttamente.','status.turnOnOcr':'Attiva l’OCR',
  'ocr.ready':'Giapponese, letto su questo computer','ocr.unavailable':'OCR giapponese non disponibile','ocr.off':'OCR disattivato',
  'anki.prepared':'Carte pronte','anki.todo':'Da collegare','anki.connected':'Collegato','anki.notConnected':'Non collegato','anki.connectedReady':'Collegato, carte pronte',
  'anki.openHint':'Apri Anki e verifica AnkiConnect. ','anki.badDeck':'Nome mazzo non valido','anki.version':'È richiesto AnkiConnect versione 6.',
  'anki.missingModel':'In Anki manca il tipo di nota "{model}" usato da Yomitan su Firefox.','anki.otherFields':'Il tipo di nota "{model}" in Anki ha campi diversi da quelli previsti.',
  'anki.notes':'Frequenza {frequency-harmonic-rank} · Fonte: {document-title}','anki.template':'Riconoscimento',
  'tray.tip':'YomiDesktop · {key} per cercare','tray.paused':'YomiDesktop · In pausa','tray.open':'Apri YomiDesktop','tray.off':'Disattiva','tray.on':'Attiva','tray.quit':'Esci',
  'tray.state.ax':'Accessibilità disattivata','tray.state.screen':'L’OCR richiede Registrazione schermo','tray.state.paused':'In pausa','tray.state.installing':'Installazione dei dizionari…','tray.state.starting':'Avvio di YomiDesktop…','tray.state.error':'YomiDesktop non è partito','tray.state.ready':'Premi {key} su una parola per cercarla',
  'tray.allowAx':'Consenti Accessibilità…','tray.allowScreen':'Consenti Registrazione schermo…','tray.pause':'Metti in pausa YomiDesktop','tray.resume':'Riprendi YomiDesktop','tray.ocr':'Leggi le immagini (OCR)','tray.login':'Apri al login','tray.settings':'Impostazioni…','tray.quitApp':'Esci da YomiDesktop',
  'hint.noDirect':'Qui il testo non si legge. Attiva l’OCR nella barra dei menu.','hint.screen':'Consenti Registrazione schermo nella barra dei menu per leggere le immagini.','hint.installing':'I dizionari si stanno ancora installando.',
  'window.options':'Opzioni YomiDesktop','manual':'Ricerca manuale',
  'err.engine':'Il motore Yomitan non risponde.','err.noEngine':'Motore non disponibile','err.unauthorized':'Richiesta non autorizzata','err.badKey':'Tasto non valido',
  'err.starting':'Il motore si sta ancora avviando. Riprova tra qualche secondo.','err.command':'Comando non supportato',
  'popup.ocr':'Testo riconosciuto localmente dallo schermo',
  'setup.title':'Configurazione di YomiDesktop','bimport.title':'Usi già Yomitan nel browser?','bimport.option':'{browser} ({profile}, {size} MB)','bimport.copy':'Copia dizionari e impostazioni','bimport.note':'Tutti i dizionari e le impostazioni, Anki compreso (anche la chiave AnkiConnect). {browser} può restare aperto. YomiDesktop si riavvia; i dizionari attuali restano come copia di sicurezza.','bimport.noteNoSettings':'Tutti i dizionari (questo profilo non ha impostazioni salvate). {browser} può restare aperto. YomiDesktop si riavvia; i dizionari attuali restano come copia di sicurezza.','bimport.copying':'Copia in corso… tieni aperta questa finestra.','bimport.restarting':'Copiato. YomiDesktop si sta riavviando…','bimport.done':'Copiato da {browser} ({profile}): {n} dizionari e le tue impostazioni.','bimport.doneNoSettings':'Copiato da {browser} ({profile}): {n} dizionari (le tue impostazioni sono state mantenute).','err.browserCopy':'Una copia da un browser attende il riavvio di YomiDesktop. Riprova dopo il riavvio.','bimport.err.recover':'YomiDesktop non è riuscito a completare la copia dal browser. I tuoi dati sono conservati in {folder}. Controlla che sul disco ci sia spazio libero, poi riavvia YomiDesktop.','bimport.restored':'La copia da {browser} ({profile}) non era utilizzabile: i dizionari precedenti sono stati ripristinati.','bimport.err.no-space':'Spazio libero insufficiente per la copia.','bimport.err.changed':'{browser} ha continuato a modificare questi file durante la copia (sta installando un dizionario?). Riprova tra un minuto o chiudilo prima.','bimport.err.busy':'Installazione dei dizionari in corso. Riprova quando è finita.','bimport.err.failed':'La copia non è riuscita. Non è cambiato niente.','setup.close':'Chiudi configurazione','setup.ctrlMacNote':'Control+clic è un clic destro','setup.sub':'Configurazione guidata','setup.s1':'Tasto','setup.s2':'Dizionari','setup.s3':'Anki','setup.s4':'Fine',
  'setup.welcomeH':'Cerca il giapponese in qualsiasi app',
  'setup.welcomeP1':'Punti una parola giapponese in qualsiasi app, premi il tasto e appare la voce del dizionario. Funziona su video, giochi, visual novel, chat e immagini.',
  'setup.welcomeP2':'Se non vuoi cambiare niente, premi solo <b>Avanti</b>: le scelte consigliate sono già pronte.','setup.welcomeP2.mac':'Attiva Accessibilità qui sotto, poi premi <b>Avanti</b>. Il resto è già pronto.','setup.donePerm':'Accessibilità è ancora disattivata, quindi le ricerche non funzionano ancora. Consentila qui:','perm.first':'Prima consenti Accessibilità qui sotto. Fino ad allora il tasto non fa niente.',
  'setup.installApp':'Installa YomiDesktop su questo PC (consigliato)','setup.installWhy':'Avrà un collegamento nel menu Start e comparirà tra le app di Windows, così lo disinstalli come ogni altro programma. Non scarica niente.',
  'setup.installDesktop':'Collegamento sul desktop','setup.installing':'Installazione… {pct}%','setup.installRestart':'Installato. YomiDesktop si sta riavviando…','setup.installFail':'Installazione non riuscita: ',
  'setup.installedNote':'Installato. Puoi cancellare lo ZIP e la cartella che avevi estratto.',
  'setup.keyH':'Con quale tasto vuoi cercare?','setup.keyP':'Punti la parola, premi il tasto e appare il popup.',
  'setup.recommended':'Consigliato','setup.altNote':'Apre i menu in alcune app',
  'setup.dictH':'Quali dizionari vuoi?','setup.dictP':'Quelli selezionati sono i consigliati. Vengono scaricati dai siti ufficiali.',
  'setup.dictWait':'Avvio del motore dei dizionari…','setup.infoFail':'YomiDesktop non risponde ancora. Attendi un momento, poi premi di nuovo Avanti.','setup.dictPick':'Togli la spunta a quelli che non vuoi. L’installazione richiede 5–15 minuti: tieni aperta questa finestra.','setup.dictAll':'Hai già tutti i dizionari consigliati.',
  'setup.dictHave':'Già presente','setup.dictOk':'Installato','setup.dictFail':'Non riuscito','setup.dontClose':'Non chiudere la finestra',
  'setup.dictSomeFailed':'{n} non installati (controlla la connessione). Premi di nuovo per riprovare, oppure vai avanti.','setup.dictDone':'Dizionari installati.','setup.dictDownloading':'Scarico {title} ({i} di {n})…','setup.dictProgress':'Installo {title} ({i} di {n})…',
  'setup.ankiH':'Vuoi creare carte Anki?','setup.ankiP':'Con un clic nel popup la parola diventa una carta, con lettura, frase e audio.',
  'setup.anki1':'<b>Installa e apri Anki.</b>','setup.ankiDownload':'Scarica Anki',
  'setup.anki2':'<b>Aggiungi AnkiConnect.</b> In Anki apri Strumenti → Componenti aggiuntivi → Ottieni componenti aggiuntivi (in inglese: Tools → Add-ons → Get Add-ons) e incolla questo codice:','setup.copy':'Copia','setup.copied':'Copiato','setup.copyFail':'Selezionalo e copialo','setup.anki2b':'Poi chiudi e riapri Anki.',
  'setup.anki3':'<b>Controlla il collegamento.</b>','setup.check':'Verifica','setup.checking':'Controllo…','setup.ankiOk':'Anki è collegato','setup.ankiNo':'Anki non risponde. Controlla che sia aperto e che AnkiConnect sia installato.',
  'setup.deck':'Nome del mazzo','setup.meaning':'Scrivi già il significato sulla carta (altrimenti lo scrivi tu)',
  'setup.preparing':'Preparazione…','setup.ankiFirst':'Prima collega Anki (passi 1-3), oppure premi Salta.','setup.deckReady':'Mazzo "{deck}" pronto. Nel popup premi + per creare una carta.',
  'setup.doneH':'Tutto pronto','setup.doneHPerm':'Quasi pronto','setup.doneP1':'Apri un video, un gioco o una chat in giapponese. Punta una parola e premi <kbd id="final-key">Shift</kbd>.',
  'setup.doneP2':'Premi di nuovo il tasto, <kbd>Esc</kbd> o fai clic fuori per chiudere il popup.','setup.autostart':'Avvia YomiDesktop con Windows','setup.autostart.mac':'Apri YomiDesktop al login','setup.redo':'Puoi rifare questa configurazione quando vuoi dal pannello.',
  'setup.back':'Indietro','setup.skip':'Salta','setup.next':'Avanti','setup.install':'Installa e continua','setup.prepare':'Prepara le carte','setup.finish':'Fine',
  'setup.trySample':'Prova una ricerca in TextEdit',
  'sample.intro':'Punta una parola qui sotto e premi {key}. Esc chiude il popup.','sample.lines':'今日はいい天気です。\n私は毎朝コーヒーを飲みます。\n駅の近くに新しい店があります。\n週末に友達と映画を見ました。\nこの本はとても面白いです。','sample.fallback':'Non appare niente? Clicca l’icona di YomiDesktop nella barra dei menu.',
  'kind.dictionary':'Dizionario','kind.names':'Nomi','kind.kanji':'Kanji','kind.frequency':'Frequenza',
  'about.jitendex':'Giapponese → inglese, completo e aggiornato','about.jmnedict':'Nomi di persone, luoghi e marchi','about.kanjidic':'Significato, letture e tratti dei kanji',
  'about.bccwj':'Quanto è comune nella lingua scritta','about.jpdb':'Quanto è comune in anime, romanzi e giochi','about.jiten':'Frequenza generale da jiten.moe',
  'about.jiten-youtube':'Quanto è comune nei video YouTube','about.jiten-drama':'Quanto è comune nei drama',
},
};
const languages={en:'English',it:'Italiano'};
function translator(language){
  const table=strings[language]||strings.en;
  return (key,vars={})=>String(table[key]??strings.en[key]??key).replace(/\{(\w+)\}/g,(m,name)=>Object.hasOwn(vars,name)?String(vars[name]):m);
}
// Fills elements marked data-i18n (text), data-i18n-html (trusted markup from this file) and data-i18n-title.
function apply(doc,t){
  for(const e of doc.querySelectorAll('[data-i18n]'))e.textContent=t(e.dataset.i18n);
  for(const e of doc.querySelectorAll('[data-i18n-html]'))e.innerHTML=t(e.dataset.i18nHtml);
  for(const e of doc.querySelectorAll('[data-i18n-title]'))e.title=t(e.dataset.i18nTitle);
}
const api={strings,languages,translator,apply};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.I18N=api;
})(this);
