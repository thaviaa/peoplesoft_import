/**
 * merge_import_created_users.js  (ADO 269768 follow-up, batch 2)
 * Same logic as merge_user_pairs.js, with the 146 import-created users.
 * Scripts - Background, Global. Merges confirmed duplicate pairs of sys_user records:
 * re-points every reference (tasks, approvals, assets, manager fields, ...), moves group
 * memberships and directly assigned roles, copies the Employee ID if the survivor has none,
 * then retires the other record (delete or deactivate).
 *
 * MODE = 'report'  -> no changes. For each pair prints both records with last login,
 *                     reference counts, groups and roles, and a suggested survivor.
 * MODE = 'execute' -> merges. Only pairs with `keep` set ('a' or 'b') are merged.
 *
 * Retire options per pair:
 *   'delete'     record created by the PeopleSoft import (not in Entra). Deleted like the cleanup.
 *   'deactivate' Entra-provisioned record. Set inactive + locked out, NOT deleted, because Entra
 *                owns it: ask the Identity team to disable/remove that Entra account, or the next
 *                provisioning sync can reactivate it.
 *
 * Before execute: export the records as XML (the report prints a list URL).
 */
var MODE = 'report';      // 'report' | 'execute'
var SAMPLE_REFS = 8;      // reference tables to show per record in the report

// keep: '' = decide after report, 'a' or 'b' = record to keep. retire: 'delete' | 'deactivate'
var PAIRS = [
    // Users created 2025-11-26 10:29 by an asset import (assigned_to reference, choice action = create).
    // a = fake record (blank User ID, never signed in) -> delete; b = real user matched by User ID/name -> keep.
    // 141 from diagnostics/match_blank_userid_users.js (AUTO) + 5 resolved by hand (digit suffix / middle initial).
    { name: 'Adreinna Jerald', a: 'e34a350c93adb25045f3b1266aba10ca', b: 'f46f86b497bb9550cc467d021153af3a', keep: 'b', retire: 'delete' },
    { name: 'Aishah Mujahid', a: '8e5a790c93adb25045f3b1266aba1003', b: '9050da7c97bb9550cc467d021153af76', keep: 'b', retire: 'delete' },
    { name: 'Al Weston', a: '334a350c93adb25045f3b1266aba10cf', b: 'acf052789733995030aab2a3f153af4f', keep: 'b', retire: 'delete' },
    { name: 'AlbertMc McClure', a: 'f55a390c93adb25045f3b1266aba10ee', b: 'ff81d6f497fb9550cc467d021153af76', keep: 'b', retire: 'delete' },
    { name: 'Alejandra Murrieta', a: '9e5a790c93adb25045f3b1266aba105e', b: '474f4ef897ff595030aab2a3f153afec', keep: 'b', retire: 'delete' },
    { name: 'Allen Garlow', a: '985ab50c93adb25045f3b1266aba1024', b: '10b09a3097fb9550cc467d021153af33', keep: 'b', retire: 'delete' },
    { name: 'AmyMc McMahan', a: '295a390c93adb25045f3b1266aba1001', b: '51701ebc97bb9550cc467d021153af39', keep: 'b', retire: 'delete' },
    { name: 'AnaHerrera HerreraTurpin', a: '415af50c93adb25045f3b1266aba106f', b: 'e5121e709773995030aab2a3f153af68', keep: 'b', retire: 'delete' },
    { name: 'Angie Craig', a: 'd95af50c93adb25045f3b1266aba10a7', b: '4affceb897bb9550cc467d021153affa', keep: 'b', retire: 'delete' },
    { name: 'AshleighAlexander AlexanderHilton', a: 'cc5a750c93adb25045f3b1266aba10ca', b: '4002deb897fb9550cc467d021153af56', keep: 'b', retire: 'delete' },
    { name: 'BrendaMc McLuskie', a: '485a750c93adb25045f3b1266aba10c8', b: 'de44888f93abc25045f3b1266aba1083', keep: 'b', retire: 'delete' },
    { name: 'Brent Cook', a: '585ab50c93adb25045f3b1266aba1040', b: '5d3f82f897ff595030aab2a3f153afa6', keep: 'b', retire: 'delete' },
    { name: 'Brianna Anthony', a: 'd55af50c93adb25045f3b1266aba10a1', b: '216eab0b978bf11064a937671153af06', keep: 'b', retire: 'delete' },
    { name: 'BriAnna Cox', a: '655a390c93adb25045f3b1266aba1076', b: '17601abc97bb9550cc467d021153af94', keep: 'b', retire: 'delete' },
    { name: 'BrooklynLa LaChance', a: '695a390c93adb25045f3b1266aba1056', b: 'b19c2a2093bb1a100aae32d51bba10ee', keep: 'b', retire: 'delete' },
    { name: 'Bryan Turner', a: '8c5a750c93adb25045f3b1266aba10e2', b: '835f82b497bb9550cc467d021153aff9', keep: 'b', retire: 'delete' },
    { name: 'BryanDaSilva DaSilvaRamos', a: 'fc5af50c93adb25045f3b1266aba1006', b: 'ed2231dd93621a1045f3b1266aba1049', keep: 'b', retire: 'delete' },
    { name: 'CaroleMc McKernan', a: '825a790c93adb25045f3b1266aba1028', b: '475f863c97ff595030aab2a3f153af79', keep: 'b', retire: 'delete' },
    { name: 'CassieDe DeSha', a: 'bc5af50c93adb25045f3b1266aba103c', b: 'd54fcaf897ff595030aab2a3f153af7e', keep: 'b', retire: 'delete' },
    { name: 'CherylMc McDow', a: 'b95a390c93adb25045f3b1266aba10b7', b: '557f427c97ff595030aab2a3f153af5b', keep: 'b', retire: 'delete' },
    { name: 'ChinitaCraighead Craighead-Davis', a: '6c5ab50c93adb25045f3b1266aba10d4', b: '13bf027897bb9550cc467d021153afef', keep: 'b', retire: 'delete' },
    { name: 'ChristineCleophat Cleophat-Mickle', a: '3b4a750c93adb25045f3b1266aba1003', b: 'f2805e749733995030aab2a3f153af60', keep: 'b', retire: 'delete' },
    { name: 'Christopher Gosda', a: 'bf4a350c93adb25045f3b1266aba10d4', b: '82409af09733995030aab2a3f153af0e', keep: 'b', retire: 'delete' },
    { name: 'Christopher Means', a: '065a790c93adb25045f3b1266aba101a', b: '6791d2bc9733995030aab2a3f153afc2', keep: 'b', retire: 'delete' },
    { name: 'Christopher Richardson', a: 'ce5a790c93adb25045f3b1266aba1037', b: '21a1923897fb9550cc467d021153afb0', keep: 'b', retire: 'delete' },
    { name: 'Chynaya Maley', a: '685ab50c93adb25045f3b1266aba10b0', b: 'e55472b7937f625045f3b1266aba10ae', keep: 'b', retire: 'delete' },
    { name: 'CodyMc McCombs', a: '065a790c93adb25045f3b1266aba103d', b: '74d11efc9733995030aab2a3f153afa2', keep: 'b', retire: 'delete' },
    { name: 'Cornelius Greer', a: 'ad5a390c93adb25045f3b1266aba1047', b: '2791def497fb9550cc467d021153af62', keep: 'b', retire: 'delete' },
    { name: 'Danenon Burnette', a: 'c15af50c93adb25045f3b1266aba105c', b: '58011a789733995030aab2a3f153af29', keep: 'b', retire: 'delete' },
    { name: 'Daniel Johnson2', a: 'dd5af50c93adb25045f3b1266aba10e7', b: '78f09ab097fb9550cc467d021153afcc', keep: 'b', retire: 'delete' },
    { name: 'Danielle Shaddix', a: '295a390c93adb25045f3b1266aba1045', b: '5341d67497fb9550cc467d021153af7f', keep: 'b', retire: 'delete' },
    { name: 'DarianBaker BakerWatson', a: 'f05af50c93adb25045f3b1266aba1034', b: '0011de789733995030aab2a3f153affc', keep: 'b', retire: 'delete' },
    { name: 'DarrenDu DuBose', a: '4e5a790c93adb25045f3b1266aba1013', b: 'afaf0ebc97ff595030aab2a3f153af83', keep: 'b', retire: 'delete' },
    { name: 'Denise Steele-Campbell', a: '465a790c93adb25045f3b1266aba1017', b: '76ee0eb097bb9550cc467d021153af06', keep: 'b', retire: 'delete' },
    { name: 'DeniseSyles Syles-Ballard', a: '745ab50c93adb25045f3b1266aba10f9', b: '06af463897bb9550cc467d021153af14', keep: 'b', retire: 'delete' },
    { name: 'Devin Latney2', a: '355a390c93adb25045f3b1266aba10c3', b: '0b411ef89733995030aab2a3f153af5b', keep: 'b', retire: 'delete' },
    { name: 'DianeMc McClung', a: '065a790c93adb25045f3b1266aba1030', b: '018092fc97bb9550cc467d021153afe1', keep: 'b', retire: 'delete' },
    { name: 'Don Ceccarelli', a: '605ab50c93adb25045f3b1266aba10cf', b: 'cd7092749733995030aab2a3f153afaf', keep: 'b', retire: 'delete' },
    { name: 'DorieMc McIntosh', a: '555af50c93adb25045f3b1266aba10e3', b: '9c625fcc9793d910cc467d021153af28', keep: 'b', retire: 'delete' },
    { name: 'Duane Shepherd', a: 'c05a750c93adb25045f3b1266aba1021', b: '6c62dfcc9793d910cc467d021153af26', keep: 'b', retire: 'delete' },
    { name: 'Edward Yeager', a: '7b4a350c93adb25045f3b1266aba10f2', b: '033f067497bb9550cc467d021153af4d', keep: 'b', retire: 'delete' },
    { name: 'ELisa Guarda', a: 'ed5a390c93adb25045f3b1266aba1028', b: 'e8f052789733995030aab2a3f153af11', keep: 'b', retire: 'delete' },
    { name: 'Elizabeth Swann', a: '795a390c93adb25045f3b1266aba10a9', b: '077096749733995030aab2a3f153afb8', keep: 'b', retire: 'delete' },
    { name: 'ElyseHamilton Hamilton-Childres', a: '495af50c93adb25045f3b1266aba105e', b: '31ffceb897bb9550cc467d021153af40', keep: 'b', retire: 'delete' },
    { name: 'EricaMuse MuseHart2', a: '8d5af50c93adb25045f3b1266aba1055', b: 'b3c5bb8f47172e9050edcb94116d4338', keep: 'b', retire: 'delete' },
    { name: 'Erin Nixon', a: 'fb4a350c93adb25045f3b1266aba10fa', b: 'e6fe867897ff595030aab2a3f153af2e', keep: 'b', retire: 'delete' },
    { name: 'ErskineNaniels Daniels', a: 'a55a390c93adb25045f3b1266aba104b', b: 'c41fcef097bb9550cc467d021153af5c', keep: 'b', retire: 'delete' },
    { name: 'Gina Federal', a: '7d5a390c93adb25045f3b1266aba10f0', b: '7e80d6fc97bb9550cc467d021153af4c', keep: 'b', retire: 'delete' },
    { name: 'GregTaylor TaylorJr', a: '9c5a750c93adb25045f3b1266aba10e9', b: '934f220183d2d29065c79b00feaad385', keep: 'b', retire: 'delete' },
    { name: 'Hial Eban', a: '345ab50c93adb25045f3b1266aba10fc', b: '2430deb09733995030aab2a3f153af13', keep: 'b', retire: 'delete' },
    { name: 'HopeMc McIntosh', a: 'da5a790c93adb25045f3b1266aba1052', b: 'b5c0567097fb9550cc467d021153af91', keep: 'b', retire: 'delete' },
    { name: 'Ieshishua Pierce', a: '995af50c93adb25045f3b1266aba10d9', b: 'd14f0a7497bb9550cc467d021153af6e', keep: 'b', retire: 'delete' },
    { name: 'James Knight', a: '205ab50c93adb25045f3b1266aba10a2', b: 'e731127497fb9550cc467d021153affc', keep: 'b', retire: 'delete' },
    { name: 'Jared Walker', a: 'c45a750c93adb25045f3b1266aba101c', b: 'd141d27497fb9550cc467d021153af83', keep: 'b', retire: 'delete' },
    { name: 'Jason Rayfield', a: 'c45a750c93adb25045f3b1266aba103e', b: '100f8a7897ff595030aab2a3f153afcc', keep: 'b', retire: 'delete' },
    { name: 'Jayla Chrisp2', a: '8a5a790c93adb25045f3b1266aba1032', b: '226116b497fb9550cc467d021153af5f', keep: 'b', retire: 'delete' },
    { name: 'Jeff Price', a: 'ff4a350c93adb25045f3b1266aba10d1', b: '0b4fca7497bb9550cc467d021153afaf', keep: 'b', retire: 'delete' },
    { name: 'Jessica Grenia', a: 'f34a350c93adb25045f3b1266aba10f0', b: '3a49294f47482a9050edcb94116d4342', keep: 'b', retire: 'delete' },
    { name: 'JessicaWood WoodAlford', a: '0d5af50c93adb25045f3b1266aba1083', b: 'dc711ab497fb9550cc467d021153afb1', keep: 'b', retire: 'delete' },
    { name: 'Jia Wei', a: '374a350c93adb25045f3b1266aba10e5', b: '45e0d2b097fb9550cc467d021153afff', keep: 'b', retire: 'delete' },
    { name: 'Joe Hack', a: 'd85ab50c93adb25045f3b1266aba1019', b: '72de0a3897ff595030aab2a3f153af7b', keep: 'b', retire: 'delete' },
    { name: 'John Waltonll', a: '165a790c93adb25045f3b1266aba105a', b: '409f0e7c97ff595030aab2a3f153af6f', keep: 'b', retire: 'delete' },
    { name: 'JordanMc McClenic', a: '8e5a790c93adb25045f3b1266aba103a', b: '7b811af497fb9550cc467d021153af88', keep: 'b', retire: 'delete' },
    { name: 'JoshuaMc McSwain', a: '585ab50c93adb25045f3b1266aba104f', b: 'c36f8e3c97ff595030aab2a3f153af58', keep: 'b', retire: 'delete' },
    { name: 'JuanMesta MestaAmador', a: 'ec5ab50c93adb25045f3b1266aba10b2', b: '01cf86fc97ff595030aab2a3f153af86', keep: 'b', retire: 'delete' },
    { name: 'KarenWeston Weston-Chien', a: '2f4a350c93adb25045f3b1266aba10c3', b: '0f4baa39938bcb100aae32d51bba1076', keep: 'b', retire: 'delete' },
    { name: 'Karyn Jackson', a: '8a5a790c93adb25045f3b1266aba103f', b: '514f0a7497bb9550cc467d021153af87', keep: 'b', retire: 'delete' },
    { name: 'Kathaleen Koegel', a: '195af50c93adb25045f3b1266aba10bd', b: '3bb0527097fb9550cc467d021153af95', keep: 'b', retire: 'delete' },
    { name: 'KathrynMc McCoy', a: '895af50c93adb25045f3b1266aba108a', b: '41e0d2b097fb9550cc467d021153af6a', keep: 'b', retire: 'delete' },
    { name: 'Kathy Pond', a: 'a95a390c93adb25045f3b1266aba1009', b: 'db4fcef897ff595030aab2a3f153af2f', keep: 'b', retire: 'delete' },
    { name: 'KathyMc McNeill', a: '215a390c93adb25045f3b1266aba102d', b: '40c0d27097fb9550cc467d021153af17', keep: 'b', retire: 'delete' },
    { name: 'Katie Stiening', a: 'f45af50c93adb25045f3b1266aba1014', b: '796056bc97bb9550cc467d021153af9d', keep: 'b', retire: 'delete' },
    { name: 'Kerri Hable', a: 'ca5a790c93adb25045f3b1266aba104b', b: '3a5ca5ac9791a110cc467d021153af73', keep: 'b', retire: 'delete' },
    { name: 'KristoferDe DeBerry', a: 'e45ab50c93adb25045f3b1266aba10a8', b: 'b0df8efc97ff595030aab2a3f153affa', keep: 'b', retire: 'delete' },
    { name: 'LaKeisha Boggan', a: '045a750c93adb25045f3b1266aba10e5', b: 'c551da7497fb9550cc467d021153afde', keep: 'b', retire: 'delete' },
    { name: 'Landon Greene', a: '185ab50c93adb25045f3b1266aba102a', b: '35505e7c97bb9550cc467d021153afb2', keep: 'b', retire: 'delete' },
    { name: 'Laterius Brown', a: '0e5a790c93adb25045f3b1266aba101d', b: '84115af097fb9550cc467d021153af53', keep: 'b', retire: 'delete' },
    { name: 'LaToya Clark', a: '195af50c93adb25045f3b1266aba10f6', b: '67919ef497fb9550cc467d021153aff2', keep: 'b', retire: 'delete' },
    { name: 'LaureenWkeze Ekeze', a: '905ab50c93adb25045f3b1266aba1057', b: 'ce409af09733995030aab2a3f153af96', keep: 'b', retire: 'delete' },
    { name: 'LavetteMc McClean', a: '915af50c93adb25045f3b1266aba10bb', b: 'd5d092389733995030aab2a3f153af7e', keep: 'b', retire: 'delete' },
    { name: 'LeslieMc McDowell', a: '4c5a750c93adb25045f3b1266aba1040', b: '0fde46b097bb9550cc467d021153af13', keep: 'b', retire: 'delete' },
    { name: 'Lynn Lathan', a: '395a390c93adb25045f3b1266aba10a0', b: '532f0e3497bb9550cc467d021153afde', keep: 'b', retire: 'delete' },
    { name: 'Maria Hill', a: '015af50c93adb25045f3b1266aba107b', b: 'a8c341429753ed5064a937671153afaa', keep: 'b', retire: 'delete' },
    { name: 'MarieZeigler Zeigler', a: '9c5ab50c93adb25045f3b1266aba102c', b: 'c7cfc67897bb9550cc467d021153affa', keep: 'b', retire: 'delete' },
    { name: 'MarshaOrien O\'Brien', a: 'f55a390c93adb25045f3b1266aba107a', b: 'e9bf4e3897bb9550cc467d021153afad', keep: 'b', retire: 'delete' },
    { name: 'Marvin Stroud', a: '185ab50c93adb25045f3b1266aba1039', b: '41e05a389733995030aab2a3f153afc8', keep: 'b', retire: 'delete' },
    { name: 'Mary Caldwell', a: '7b4a750c93adb25045f3b1266aba1007', b: 'c4af023897bb9550cc467d021153afa8', keep: 'b', retire: 'delete' },
    { name: 'MaryAnn Priester', a: '9c5ab50c93adb25045f3b1266aba1030', b: '076fcab497bb9550cc467d021153af6d', keep: 'b', retire: 'delete' },
    { name: 'Matthew Walker2', a: '055af50c93adb25045f3b1266aba108f', b: '821f823497bb9550cc467d021153af53', keep: 'b', retire: 'delete' },
    { name: 'Matthew Whirley', a: '545ab50c93adb25045f3b1266aba1017', b: 'c97092749733995030aab2a3f153af1a', keep: 'b', retire: 'delete' },
    { name: 'Matthew Woolever', a: '885a750c93adb25045f3b1266aba1028', b: '7711d6b89733995030aab2a3f153af20', keep: 'b', retire: 'delete' },
    { name: 'Megan ONeal', a: '915af50c93adb25045f3b1266aba10ed', b: '2bbf427897bb9550cc467d021153af52', keep: 'b', retire: 'delete' },
    { name: 'MelissaMc McLean', a: '385af50c93adb25045f3b1266aba1011', b: '456fc6b497bb9550cc467d021153af1a', keep: 'b', retire: 'delete' },
    { name: 'Modesty Dunbar', a: 'b55a390c93adb25045f3b1266aba10b3', b: 'ae909efc97bb9550cc467d021153afa2', keep: 'b', retire: 'delete' },
    { name: 'MoniqueGraham Graham-Hosin', a: '0a5a790c93adb25045f3b1266aba102a', b: 'f3b0d6f49733995030aab2a3f153af07', keep: 'b', retire: 'delete' },
    { name: 'Natasha Evans2', a: '8c5a750c93adb25045f3b1266aba1014', b: '51a196bc9733995030aab2a3f153af49', keep: 'b', retire: 'delete' },
    { name: 'Nathan Tavares2', a: 'f85af50c93adb25045f3b1266aba1037', b: '4062df08975fd91030aab2a3f153af56', keep: 'b', retire: 'delete' },
    { name: 'NathanaelNunez Nunez', a: '5d5af50c93adb25045f3b1266aba10c2', b: '1240d67c97bb9550cc467d021153afac', keep: 'b', retire: 'delete' },
    { name: 'Nicholas Miller', a: '4c5a750c93adb25045f3b1266aba10d1', b: '4db1debc9733995030aab2a3f153af07', keep: 'b', retire: 'delete' },
    { name: 'Pam Howze', a: 'bb4a350c93adb25045f3b1266aba10fd', b: '67af4ebc97ff595030aab2a3f153af57', keep: 'b', retire: 'delete' },
    { name: 'Perry Eubanks', a: '774a350c93adb25045f3b1266aba10e9', b: '197f427c97ff595030aab2a3f153af99', keep: 'b', retire: 'delete' },
    { name: 'Phoebe Jackson2', a: '945ab50c93adb25045f3b1266aba1099', b: 'dc91ebca47c7035050edcb94116d438f', keep: 'b', retire: 'delete' },
    { name: 'RandyJohnson Johnson', a: '745af50c93adb25045f3b1266aba101b', b: 'a8629348975fd91030aab2a3f153af65', keep: 'b', retire: 'delete' },
    { name: 'RebekahWilliams WilliamsChighali', a: 'cc5a750c93adb25045f3b1266aba1018', b: '973116f89733995030aab2a3f153afae', keep: 'b', retire: 'delete' },
    { name: 'Robert Edman', a: '9c5ab50c93adb25045f3b1266aba1034', b: '808112f497fb9550cc467d021153afb6', keep: 'b', retire: 'delete' },
    { name: 'Roberta Valenti', a: '734a350c93adb25045f3b1266aba10f6', b: 'ff219eb89733995030aab2a3f153af69', keep: 'b', retire: 'delete' },
    { name: 'RobertMc McHenry', a: '695a390c93adb25045f3b1266aba100c', b: '7adf82309733995030aab2a3f153afe9', keep: 'b', retire: 'delete' },
    { name: 'RoshawndaWooten WootenWhite', a: '525a790c93adb25045f3b1266aba104e', b: '3169106197bb9950cc467d021153afbf', keep: 'b', retire: 'delete' },
    { name: 'SabinoNevarez NevarezGarcia', a: '055af50c93adb25045f3b1266aba103f', b: 'a5609a349733995030aab2a3f153aff6', keep: 'b', retire: 'delete' },
    { name: 'Salwah Holder', a: 'a85ab50c93adb25045f3b1266aba10ad', b: 'da409af09733995030aab2a3f153afc8', keep: 'b', retire: 'delete' },
    { name: 'SamanthaReid ReidNewton', a: '7f4a350c93adb25045f3b1266aba10d7', b: '008152f497fb9550cc467d021153af96', keep: 'b', retire: 'delete' },
    { name: 'Scott Cato', a: '3a2f423393354fd045f3b1266aba10cb', b: 'bc62dfcc9793d910cc467d021153af7d', keep: 'b', retire: 'delete' },
    { name: 'Shannon Crane2', a: 'b95a390c93adb25045f3b1266aba10c5', b: 'fb811af497fb9550cc467d021153af6f', keep: 'b', retire: 'delete' },
    { name: 'SharonMc McGriff', a: '145ab50c93adb25045f3b1266aba1013', b: '414f8af897ff595030aab2a3f153af3b', keep: 'b', retire: 'delete' },
    { name: 'ShenellPenry Henry', a: '305af50c93adb25045f3b1266aba100e', b: '6f605abc97bb9550cc467d021153af4e', keep: 'b', retire: 'delete' },
    { name: 'SherryHenderson HendersonQuarles', a: '115af50c93adb25045f3b1266aba10f3', b: '5c0f8a7897ff595030aab2a3f153af8d', keep: 'b', retire: 'delete' },
    { name: 'Song Sayvong', a: 'e15a390c93adb25045f3b1266aba1054', b: '50a05ab49733995030aab2a3f153afe9', keep: 'b', retire: 'delete' },
    { name: 'StephaniePmith Smith', a: 'b85ab50c93adb25045f3b1266aba10fe', b: '2062dfcc9793d910cc467d021153af65', keep: 'b', retire: 'delete' },
    { name: 'Tamara Ross', a: 'bd5a390c93adb25045f3b1266aba10c0', b: '8ef19e309773995030aab2a3f153af76', keep: 'b', retire: 'delete' },
    { name: 'TammyTruett Truett-Porter', a: '285ab50c93adb25045f3b1266aba10a5', b: '0a0f8e7897ff595030aab2a3f153af4b', keep: 'b', retire: 'delete' },
    { name: 'Teagan Green', a: 'a45ab50c93adb25045f3b1266aba10d9', b: 'cef19e309773995030aab2a3f153af06', keep: 'b', retire: 'delete' },
    { name: 'TerenceMc McMurray', a: '355a390c93adb25045f3b1266aba10f7', b: '120f8e7897ff595030aab2a3f153afaf', keep: 'b', retire: 'delete' },
    { name: 'TiffaniMc McCleave', a: '295a390c93adb25045f3b1266aba1030', b: 'c9b1debc9733995030aab2a3f153af20', keep: 'b', retire: 'delete' },
    { name: 'TiffanyMc McClendon', a: '785af50c93adb25045f3b1266aba1001', b: '3aeece3897ff595030aab2a3f153af86', keep: 'b', retire: 'delete' },
    { name: 'Timothy Bradley', a: 'fd5a390c93adb25045f3b1266aba10ab', b: '64ef46309733995030aab2a3f153af70', keep: 'b', retire: 'delete' },
    { name: 'TiquilaMc McNeill', a: '645ab50c93adb25045f3b1266aba10b5', b: 'c7e450578359c61065c79b00feaad3cc', keep: 'b', retire: 'delete' },
    { name: 'Tom Smith', a: 'e85ab50c93adb25045f3b1266aba10df', b: '7cee0ab097bb9550cc467d021153af86', keep: 'b', retire: 'delete' },
    { name: 'Tommy Simmons', a: 'c65a390c93adb25045f3b1266aba10fd', b: '7d009a709733995030aab2a3f153af09', keep: 'b', retire: 'delete' },
    { name: 'Tony Roux', a: 'd05ab50c93adb25045f3b1266aba1054', b: 'd00f8a7897ff595030aab2a3f153af43', keep: 'b', retire: 'delete' },
    { name: 'ToriMc McCracken', a: '6d5a390c93adb25045f3b1266aba1051', b: 'cb278ac19363529045f3b1266aba1013', keep: 'b', retire: 'delete' },
    { name: 'ToshaGriffith Griffith-Breland', a: '4a5a790c93adb25045f3b1266aba1035', b: '27919ef497fb9550cc467d021153af9b', keep: 'b', retire: 'delete' },
    { name: 'Tou Vang', a: '6c5ab50c93adb25045f3b1266aba10b8', b: 'f9fcc60a83da5a9065c79b00feaad3d9', keep: 'b', retire: 'delete' },
    { name: 'Tracy Edwards', a: '195af50c93adb25045f3b1266aba10ef', b: '00ffcab897bb9550cc467d021153af5d', keep: 'b', retire: 'delete' },
    { name: 'Vanessa Pasquier', a: 'e55a390c93adb25045f3b1266aba1004', b: 'a9bf0e3897bb9550cc467d021153af8f', keep: 'b', retire: 'delete' },
    { name: 'VanessaMuszcz Luszcz', a: '374a350c93adb25045f3b1266aba10dd', b: '855fce7497bb9550cc467d021153afab', keep: 'b', retire: 'delete' },
    { name: 'Veranda Lawrence', a: 'f15a390c93adb25045f3b1266aba10f3', b: '8d80d2fc97bb9550cc467d021153afc0', keep: 'b', retire: 'delete' },
    { name: 'Victoria OKeefe', a: '105ab50c93adb25045f3b1266aba1027', b: '07cf8afc97ff595030aab2a3f153affe', keep: 'b', retire: 'delete' },
    { name: 'Wardell Gregory2', a: 'b95a390c93adb25045f3b1266aba1099', b: 'c1329ab09773995030aab2a3f153af98', keep: 'b', retire: 'delete' },
    { name: 'William Andrews', a: '0a5a790c93adb25045f3b1266aba1023', b: 'aa61da3c9733995030aab2a3f153af07', keep: 'b', retire: 'delete' },
    { name: 'WilliamMc McLean', a: 'bf4a750c93adb25045f3b1266aba100d', b: '0271127c9733995030aab2a3f153aff5', keep: 'b', retire: 'delete' },
    { name: 'Zachary Lewis', a: '865a790c93adb25045f3b1266aba1000', b: 'd5411af89733995030aab2a3f153afe8', keep: 'b', retire: 'delete' },
    { name: 'Calvin Johnson2', a: 'd15af50c93adb25045f3b1266aba10b8', b: '2b036394939ece1045f3b1266aba1057', keep: 'b', retire: 'delete' },
    { name: 'DanielleMones Jones', a: 'ac5ab50c93adb25045f3b1266aba10bc', b: '26ef0ab897bb9550cc467d021153afd6', keep: 'b', retire: 'delete' },
    { name: 'Jennifer Williams1', a: 'b74a750c93adb25045f3b1266aba1011', b: '6edfce7897bb9550cc467d021153af75', keep: 'b', retire: 'delete' },
    { name: 'Kimberly Scott2', a: '245ab50c93adb25045f3b1266aba109c', b: '798116f497fb9550cc467d021153afa5', keep: 'b', retire: 'delete' },
    { name: 'Michael Barbour2', a: '555af50c93adb25045f3b1266aba10d3', b: '43de4a3897ff595030aab2a3f153af42', keep: 'b', retire: 'delete' }
];

var SKIP_TABLES = ['sys_audit', 'sys_history_line', 'sys_history_set', 'syslog', 'sys_email',
    'sys_journal_field', 'sys_attachment', 'sys_user_preference', 'sys_user_session',
    'sys_rollback_sequence', 'sys_import_set_row', 'sys_update_xml', 'sys_cache_flush'];
var SKIP_PREFIXES = ['ts_', 'v_', 'syslog', 'sys_rollback', 'sys_history', 'sys_audit'];
var OWNED_TABLES = ['cmn_notif_device', 'cmn_notif_message', 'live_notification'];

var execute = (MODE === 'execute');
var out = ['MODE = ' + MODE + (execute ? '' : '  (no changes made)'), 'Instance: ' + gs.getProperty('instance_name')];
var totals = { merged: 0, skipped: 0, refs: 0, groups: 0, roles: 0, deleted: 0, deactivated: 0 };

function skipTable(t) {
    if (SKIP_TABLES.indexOf(t) > -1) return true;
    for (var i = 0; i < SKIP_PREFIXES.length; i++) if (t.indexOf(SKIP_PREFIXES[i]) === 0) return true;
    return false;
}

var refFields = [];
var d = new GlideRecord('sys_dictionary');
d.addQuery('internal_type', 'reference');
d.addQuery('reference', 'sys_user');
d.query();
while (d.next()) {
    var t = d.getValue('name'), f = d.getValue('element');
    if (!t || !f || skipTable(t)) continue;
    var probe = new GlideRecord(t);
    if (probe.isValid() && probe.isValidField(f)) refFields.push({ t: t, f: f });
}

// Reference counts for every record in PAIRS, one query per reference field
var REFS = {};
function buildRefCounts(ids) {
    ids.forEach(function (id) { REFS[id] = { total: 0, byTable: {} }; });
    refFields.forEach(function (fd) {
        if (OWNED_TABLES.indexOf(fd.t) > -1) return;
        var ga = new GlideAggregate(fd.t);
        ga.addQuery(fd.f, 'IN', ids.join(','));
        ga.addAggregate('COUNT');
        ga.groupBy(fd.f);
        ga.query();
        while (ga.next()) {
            var id = ga.getValue(fd.f), c = parseInt(ga.getAggregate('COUNT'), 10);
            if (REFS[id] && c) { REFS[id].byTable[fd.t + '.' + fd.f] = c; REFS[id].total += c; }
        }
    });
}
function countRefs(id) { return REFS[id] || { total: 0, byTable: {} }; }

function listOf(table, userId, field) {
    var names = [];
    var g = new GlideRecord(table);
    g.addQuery('user', userId);
    if (table === 'sys_user_has_role') g.addQuery('inherited', false);
    g.query();
    while (g.next()) names.push(g[field].getDisplayValue());
    return names;
}

function describe(u, refs) {
    var top = Object.keys(refs.byTable).sort(function (x, y) { return refs.byTable[y] - refs.byTable[x]; })
        .slice(0, SAMPLE_REFS).map(function (k) { return k + '=' + refs.byTable[k]; }).join(', ');
    var groups = listOf('sys_user_grmember', u.getUniqueValue(), 'group');
    var roles = listOf('sys_user_has_role', u.getUniqueValue(), 'role');
    return u.getValue('user_name') + ' | email=' + (u.getValue('email') || '-') + ' | emplid=' + (u.getValue('u_employee_id') || '-') +
        ' | active=' + u.getValue('active') + ' | last login=' + (u.last_login_time.getDisplayValue() || 'never') +
        ' | created=' + u.sys_created_on.getDisplayValue() + ' by ' + u.getValue('sys_created_by') +
        '\n        refs=' + refs.total + (top ? ' (' + top + ')' : '') +
        '\n        groups=' + groups.length + (groups.length ? ' [' + groups.join(', ') + ']' : '') +
        ' | direct roles=' + roles.length + (roles.length ? ' [' + roles.join(', ') + ']' : '');
}

function suggest(a, b, ra, rb) {
    var la = a.getValue('last_login_time') || '', lb = b.getValue('last_login_time') || '';
    if (la != lb) return (la > lb ? 'a' : 'b') + ' (more recent login)';
    if (ra.total != rb.total) return (ra.total > rb.total ? 'a' : 'b') + ' (more references)';
    return (a.getValue('sys_created_on') < b.getValue('sys_created_on') ? 'a' : 'b') + ' (older record)';
}

function moveMembership(gr, table, keyField, newId) {
    var ex = new GlideRecord(table);
    ex.addQuery('user', newId);
    ex.addQuery(keyField, gr.getValue(keyField));
    ex.query();
    if (!ex.hasNext()) {
        var ins = new GlideRecord(table);
        ins.initialize();
        ins.setValue('user', newId);
        ins.setValue(keyField, gr.getValue(keyField));
        ins.insert();
    }
    gr.deleteRecord();
}

function merge(oldId, newId) {
    // only the fields that actually reference oldId (from the counts), plus owned tables
    var touched = REFS[oldId] ? Object.keys(REFS[oldId].byTable) : null;
    refFields.forEach(function (fd) {
        var isOwned = OWNED_TABLES.indexOf(fd.t) > -1;
        if (touched && !isOwned && touched.indexOf(fd.t + '.' + fd.f) < 0) return;
        var gr = new GlideRecord(fd.t);
        gr.addQuery(fd.f, oldId);
        gr.query();
        while (gr.next()) {
            if (isOwned) { gr.deleteRecord(); continue; }
            if (fd.t === 'sys_user_grmember' && fd.f === 'user') { moveMembership(gr, 'sys_user_grmember', 'group', newId); totals.groups++; }
            else if (fd.t === 'sys_user_has_role' && fd.f === 'user') {
                if (gr.getValue('inherited') == '1') continue;
                moveMembership(gr, 'sys_user_has_role', 'role', newId); totals.roles++;
            } else {
                gr.setValue(fd.f, newId);
                gr.setWorkflow(false);
                gr.update();
                totals.refs++;
            }
        }
    });
}

var allIds = [];
var pairIds = [];
PAIRS.forEach(function (p) { pairIds.push(p.a, p.b); });
buildRefCounts(pairIds);
PAIRS.forEach(function (p, i) {
    var a = new GlideRecord('sys_user'), b = new GlideRecord('sys_user');
    var lines = ['', (i + 1) + '. ' + p.name + '  [keep=' + (p.keep || 'not set') + ', retire=' + p.retire + ']'];
    if (!a.get(p.a) || !b.get(p.b)) {
        lines.push('   SKIP: record not found (a=' + a.isValidRecord() + ', b=' + b.isValidRecord() + ')');
        totals.skipped++; out.push(lines.join('\n')); return;
    }
    allIds.push(p.a, p.b);
    var ra = countRefs(p.a), rb = countRefs(p.b);
    lines.push('   a: ' + describe(a, ra));
    lines.push('   b: ' + describe(b, rb));
    lines.push('   suggested keep: ' + suggest(a, b, ra, rb));
    var ea = a.getValue('u_employee_id'), eb = b.getValue('u_employee_id');
    if (ea && eb && ea != eb) lines.push('   WARNING: different Employee IDs, probably not the same person. Not merged.');
    var loginRisk = false;
    if (p.keep === 'a' || p.keep === 'b') {
        var kRec = p.keep === 'a' ? a : b, oRec = p.keep === 'a' ? b : a;
        var lk = kRec.getValue('last_login_time') || '', lo = oRec.getValue('last_login_time') || '';
        if (lo && lo > lk) {
            loginRisk = true;
            lines.push('   WARNING: the record to retire (' + oRec.getValue('user_name') + ') has the more recent login. The user may sign in with it.' +
                ' Not merged until confirmed: set keep to the other letter, or add force: true.');
        }
    }

    if (execute) {
        if (p.keep !== 'a' && p.keep !== 'b') { lines.push('   not merged: keep not set'); totals.skipped++; }
        else if (ea && eb && ea != eb) { totals.skipped++; }
        else if (loginRisk && !p.force) { lines.push('   not merged: login warning'); totals.skipped++; }
        else {
            var keep = p.keep === 'a' ? a : b, old = p.keep === 'a' ? b : a;
            var oldId = old.getUniqueValue(), newId = keep.getUniqueValue();
            merge(oldId, newId);
            if (!keep.getValue('u_employee_id') && old.getValue('u_employee_id')) {
                var emp = old.getValue('u_employee_id');
                if (p.retire === 'deactivate') { old.setValue('u_employee_id', ''); old.update(); }
                keep.setValue('u_employee_id', emp);
                keep.update();
                lines.push('   employee ID ' + emp + ' copied to kept record');
            }
            var r = new GlideRecord('sys_user');
            if (r.get(oldId)) {
                if (p.retire === 'delete') { r.deleteRecord(); totals.deleted++; lines.push('   MERGED: kept ' + keep.getValue('user_name') + ', deleted ' + old.getValue('user_name')); }
                else {
                    r.setValue('active', false);
                    r.setValue('locked_out', true);
                    r.update();
                    totals.deactivated++;
                    lines.push('   MERGED: kept ' + keep.getValue('user_name') + ', deactivated ' + old.getValue('user_name') + ' (ask Identity to disable it in Entra)');
                }
            }
            totals.merged++;
        }
    }
    out.push(lines.join('\n'));
});

out.push('\nBackup before execute (Export > XML):\n' + gs.getProperty('glide.servlet.uri') +
    'sys_user_list.do?sysparm_query=' + encodeURIComponent('sys_idIN' + allIds.join(',')));
if (execute) out.push('\nTotals: merged=' + totals.merged + ', skipped=' + totals.skipped + ', refs re-pointed=' + totals.refs +
    ', groups moved=' + totals.groups + ', roles moved=' + totals.roles + ', deleted=' + totals.deleted + ', deactivated=' + totals.deactivated);
gs.info(out.join('\n'));
