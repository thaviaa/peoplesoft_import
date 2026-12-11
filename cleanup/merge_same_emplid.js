/**
 * merge_same_emplid.js  (ADO 269768 follow-up, batch 3)
 * Same logic as merge_user_pairs.js: 78 old inactive accounts + 3 PeopleSoft-created accounts.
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
    // Same Employee ID, one active Entra account + old inactive one(s): keep the active account, deactivate the old one,
    // move work records only (MOVE_ACCESS = false). From diagnostics/same_emplid_report.js (12/11), ONE_ACTIVE minus 6
    // name mismatches held for review (101785, 128645, 133336, 133894, 137125, 138702).
    { name: 'Jonathan Carter (101460)', a: '7cdf8a7897bb9550cc467d021153afcb', b: '8b27e997971e391064a937671153af88', keep: 'b', retire: 'deactivate' },   // Jonathan.Carter@mecklenburgcountync.gov -> Jonathan.Carter2@mecklenburgcountync.gov
    { name: 'Felicia Nash (101611)', a: '44c409ae973de91008747da71153af03', b: '473c65b1973b9d5030aab2a3f153af01', keep: 'b', retire: 'deactivate' },   // eb4635fe5a7d4c798ef939e590567489Felicia.Nash2@mecklenburgcountync -> Felicia.Nash@mecklenburgcountync.gov
    { name: 'Chris Eberly (101919)', a: 'c980d2fc97bb9550cc467d021153af82', b: 'c82c859193f2f2d045f3b1266aba109d', keep: 'b', retire: 'deactivate' },   // Chris.Eberly@mecklenburgcountync.gov -> Christopher.Eberly@mecklenburgcountync.gov
    { name: 'Richard Goodwin (101934)', a: 'ce509e7c97bb9550cc467d021153af53', b: '35e42bb49394da100aae32d51bba10ef', keep: 'b', retire: 'deactivate' },   // Richard.Goodwin@mecklenburgcountync.gov -> Richard.Goodwin2@mecklenburgcountync.gov
    { name: 'Clarissa Bethea (101978)', a: '6e30127c97bb9550cc467d021153af6e', b: '0275574493b48f500aae32d51bba1039', keep: 'b', retire: 'deactivate' },   // 4fb7cac1203b499aa6f5305b4cfdb494Clarissa.Bethea@mecklenburgcounty -> Clarisa.Bethea@mecklenburgcountync.gov
    { name: 'Mimi Curlee (105899)', a: 'f6cbaf0197b31950cc467d021153af83', b: 'e443c7044764969050edcb94116d4325', keep: 'b', retire: 'deactivate' },   // mcurlee@cmlibrary.org -> Mary.Curlee@mecklenburgcountync.gov
    { name: 'Christie Buchanan-Wellmon (105995)', a: '5f441eee9378725045f3b1266aba10db', b: '797be7cd97731950cc467d021153af18', keep: 'b', retire: 'deactivate' },   // cbuchanan@cmlibrary.org -> cbuchanan-wellmon@cmlibrary.org
    { name: 'Kb Barksdale (110269)', a: '7d5016349733995030aab2a3f153af03', b: 'f7d86d6ac39e0f90828b8dd9d00131bc', keep: 'b', retire: 'deactivate' },   // Kevin.Barksdale@mecklenburgcountync.gov -> KB.Barksdale@mecklenburgcountync.gov
    { name: 'Villegas Reginald (111455)', a: 'ba51d23c9733995030aab2a3f153af41', b: 'bd7ba38997f7d95030aab2a3f153afca', keep: 'b', retire: 'deactivate' },   // 5aef7b43c9284779b1febc1b1f947939Villegas.Reginald@mecklenburgcoun -> RVillegas@cmlibrary.org
    { name: 'v-Faith Riley (115877)', a: 'd3bf427897bb9550cc467d021153af2d', b: '854d4764934f82100aae32d51bba10fc', keep: 'b', retire: 'deactivate' },   // v-Faith.Riley@mecklenburgcountync.gov -> Faith.Riley@mecklenburgcountync.gov
    { name: 'Amanda Sprott-Goldson (116091)', a: 'd58be78997f7d95030aab2a3f153af68', b: 'e2a151ff9787e15064a937671153af8e', keep: 'b', retire: 'deactivate' },   // 26d3ce536a2f49e09157a0bb0b41140easprottgoldson@cmlibrary.org -> agoldson@cmlibrary.org
    { name: 'Keisha Portis (117067)', a: '584cb6d697bee95008747da71153af1d', b: '398f099247e4cfd450edcb94116d4352', keep: 'b', retire: 'deactivate' },   // KPortis@cmlibrary.org -> Keisha.Portis@mecklenburgcountync.gov
    { name: 'Nicole Milton (117077)', a: 'f9219ab89733995030aab2a3f153afb8', b: '86755b4847b0435850edcb94116d4392', keep: 'b', retire: 'deactivate' },   // 8b121d877c6e4f4782451d8352c02813Nicole.Milton@mecklenburgcountync -> Nicole.Milton2@mecklenburgcountync.gov
    { name: 'Laura Vallejo (117851)', a: '717ba38997f7d95030aab2a3f153af42', b: '2418496793d24b1045f3b1266aba107b', keep: 'b', retire: 'deactivate' },   // LVallejo@cmlibrary.org -> lvallejomagana@cmlibrary.org
    { name: 'Toya Smith (117994)', a: '6f021a709773995030aab2a3f153af3a', b: '23d44fa2931b83540aae32d51bba1074', keep: 'b', retire: 'deactivate' },   // Toya.Smith@mecklenburgcountync.gov -> Latoya.Smith1@mecklenburgcountync.gov
    { name: 'Glennis Davis (118135)', a: 'e2e156b897fb9550cc467d021153af22', b: '8ebaf11e9383121045f3b1266aba103c', keep: 'b', retire: 'deactivate' },   // Glennis.Davis@mecklenburgcountync.gov -> Glennis.Davis2@mecklenburgcountync.gov
    { name: 'Erica Muse-Hart (118878)', a: 'dc97e6379752651008747da71153af5a', b: 'b3c5bb8f47172e9050edcb94116d4338', keep: 'b', retire: 'deactivate' },   // Erica.Muse-Hart@mecklenburgcountync.gov -> Erica.MuseHart2@mecklenburgcountync.gov
    { name: 'Jaenae Graves (119344)', a: '2c9beb8997f7d95030aab2a3f153af70', b: 'ef04cdf647922a1050edcb94116d4351', keep: 'b', retire: 'deactivate' },   // JGraves2@cmlibrary.org -> Jaenae.Graves@mecklenburgcountync.gov
    { name: 'Ronald Campbell (119787)', a: 'b98f8a7c97ff595030aab2a3f153af0d', b: 'bd72b791971bb15008747da71153aff7', keep: 'b', retire: 'deactivate' },   // Ronald.Campbell@mecklenburgcountync.gov -> rcampbell@cmlibrary.org
    { name: 'Candi Harper (121296)', a: '021384f9938c93100aae32d51bba10f3', b: 'd240daf09733995030aab2a3f153af2c', keep: 'b', retire: 'deactivate' },   // can_harp@hotmail.com -> Candi.Harper@mecklenburgcountync.gov
    { name: 'Thelma Bradshaw (122426)', a: '38ee0ab097bb9550cc467d021153af61', b: 'e68a97164704269050edcb94116d43f9', keep: 'b', retire: 'deactivate' },   // Thelma.Bradshaw@mecklenburgcountync.gov -> Louise.Bradshaw@mecklenburgcountync.gov
    { name: 'Joshua Mason (122562)', a: 'e3d0abd997a17d10cc467d021153afe1', b: '22cffd41937cba1045f3b1266aba1055', keep: 'b', retire: 'deactivate' },   // Joshua.Mason@mecklenburgcountync.gov -> Josh.Mason@mecklenburgcountync.gov
    { name: 'Decora Cooper (124433)', a: 'db1f2944c3147690828b8dd9d001317b', b: 'b6fc09f993d13ad045f3b1266aba10d9', keep: 'b', retire: 'deactivate' },   // Decora.Cooper@mecklenburgcountync.gov -> Decora.Cooper2@mecklenburgcountync.gov
    { name: 'Ryan Parsons-Cohrs (124577)', a: 'ba809e749733995030aab2a3f153af33', b: '4a45f399975fbd1064a937671153af68', keep: 'b', retire: 'deactivate' },   // Ryan.Parsons-Cohrs@mecklenburgcountync.gov -> Ryan.ParsonsCohrs@mecklenburgcountync.gov
    { name: 'Becca Mace (125562)', a: '76f783608395461065c79b00feaad37d', b: 'e66be74997f7d95030aab2a3f153afdc', keep: 'b', retire: 'deactivate' },   // 470401e46f6644a5831c10e40c8f501abmace2@cmlibrary.org -> BMace@cmlibrary.org
    { name: 'Kim Mackey (126892)', a: '4411de789733995030aab2a3f153af5a', b: '63ee7654932e22500aae32d51bba10f7', keep: 'b', retire: 'deactivate' },   // Kimberly.Mackey@mecklenburgcountync.gov -> Kim.Mackey@mecklenburgcountync.gov
    { name: 'Pearlie Gillespie (126937)', a: '21a0e78ac3c47e50828b8dd9d0013102', b: '8f592df8978ea95064a937671153af65', keep: 'b', retire: 'deactivate' },   // 96a634fbcedb4267bed62c9361c6e4c4Pearlie.Gillespie15843@mecktech.o -> Pearlie.Gillespie@Mecknc.gov
    { name: 'Nicole Johnson (128160)', a: '1e20173697246510cc467d021153afcb', b: '4f51de7497fb9550cc467d021153af76', keep: 'b', retire: 'deactivate' },   // Nicole.Johnson2@mecklenburgcountync.gov -> Nicole.Johnson@mecklenburgcountync.gov
    { name: 'Jade Gittens (129046)', a: 'cbb15e3897fb9550cc467d021153af6c', b: 'b7826cda97c7f99008747da71153af21', keep: 'b', retire: 'deactivate' },   // Jade.Gittens@mecklenburgcountync.gov -> jevans@cmlibrary.org
    { name: 'Karina Ventura (129349)', a: '4e7be7cd97731950cc467d021153afad', b: '3ade6f59974d061064a937671153afd4', keep: 'b', retire: 'deactivate' },   // kventura@cmlibrary.org -> kventuraarrazola@cmlibrary.org
    { name: 'Denise Montoya (130003)', a: 'c5b1debc9733995030aab2a3f153af52', b: '5b7fd566939baa100aae32d51bba10ea', keep: 'b', retire: 'deactivate' },   // Denise.Montoya@mecklenburgcountync.gov -> Denise.MontoyaGarcia@mecklenburgcountync.gov
    { name: 'David Lukoji (130073)', a: 'da619a3c9733995030aab2a3f153af97', b: '0cabc2dd9779861037b0b0e8c253afce', keep: 'b', retire: 'deactivate' },   // David.Lukoji@mecklenburgcountync.gov -> David.Lukoji2@mecklenburgcountync.gov
    { name: 'Cindy Brinkley (130114)', a: '8229119083614e1065c79b00feaad333', b: '1f3a2dfc978ea95064a937671153af3c', keep: 'b', retire: 'deactivate' },   // cbrinkley@cmlibrary.org -> Cindy.Brinkley@mecklenburgcountync.gov
    { name: 'Jhadarria Neal (130457)', a: 'fb57eb0197f7d95030aab2a3f153afbe', b: '773a23c793aa86d045f3b1266aba103f', keep: 'b', retire: 'deactivate' },   // Jhadarria.Neal@mecklenburgcountync.gov -> Darria.Neal@mecklenburgcountync.gov
    { name: 'Itzell Trejo Leal (130705)', a: 'e6d11e7897fb9550cc467d021153af63', b: '5a6bcefb93e4cb500aae32d51bba10f1', keep: 'b', retire: 'deactivate' },   // Itzell.TrejoLeal@mecklenburgcountync.gov -> Itzell.Hurtado@mecklenburgcountync.gov
    { name: 'Phoebe Jackson (131058)', a: '2ee156b897fb9550cc467d021153af15', b: 'dc91ebca47c7035050edcb94116d438f', keep: 'b', retire: 'deactivate' },   // Phoebe.Jackson2@mecklenburgcountync.gov -> Phoebe.Jackson@mecklenburgcountync.gov
    { name: 'Robert Nibarger (131374)', a: 'eed1defc9733995030aab2a3f153af41', b: '4ae5a95397287d90cc467d021153af4d', keep: 'b', retire: 'deactivate' },   // Bob.Nibarger@mecklenburgcountync.gov -> Robert.Nibarger@mecklenburgcountync.gov
    { name: 'Jasmine Trent (131491)', a: 'a3072acb97bfd11030aab2a3f153af79', b: 'd38555e993d39a1045f3b1266aba10b6', keep: 'b', retire: 'deactivate' },   // JasorJasmine.Trent@mecklenburgcountync.gov -> Jas.Trent@mecklenburgcountync.gov
    { name: 'Mario Lopez (131514)', a: '96e08cb9977fe910cc467d021153af93', b: '89f96d5097d06550cc467d021153affe', keep: 'b', retire: 'deactivate' },   // mlopez@cmlibrary.org -> Mario.Lopez@mecklenburgcountync.gov
    { name: 'Anique Davis (132059)', a: '004ae3a097be691064a937671153afd2', b: '76a2dea09703251008747da71153af7e', keep: 'b', retire: 'deactivate' },   // 8fb3b0cea6b541c6ae23b230588d7b7aAnique.Davis2@mecklenburgcountync -> Anique.Davis@mecklenburgcountync.gov
    { name: 'Alejandra Flores (132079)', a: '8c4a272497be615008747da71153afcf', b: '359c666047fb9e1050edcb94116d4384', keep: 'b', retire: 'deactivate' },   // Alejandra.Flores@mecklenburgcountync.gov -> Alejandra.Flores2@mecklenburgcountync.gov
    { name: 'Natalie Johnson (132461)', a: 'c62cc0b697372150cc467d021153af5d', b: '0e0256709773995030aab2a3f153af8e', keep: 'b', retire: 'deactivate' },   // Natalie.Johnson2@mecklenburgcountync.gov -> Natalie.Johnson@mecklenburgcountync.gov
    { name: 'Lissette Ordonez (132844)', a: 'd695e49d9791bd9030aab2a3f153af69', b: '701aadbc978ea95064a937671153af64', keep: 'b', retire: 'deactivate' },   // Lissette.Ordonez2@mecklenburgcountync.gov -> Lissette.Ordonez@mecklenburgcountync.gov
    { name: 'Stephen Longstreet (132929)', a: '3dab60c447dcda1050edcb94116d4324', b: 'a05af4e04781561050edcb94116d43cc', keep: 'b', retire: 'deactivate' },   // PK.Longstreet@mecklenburgcountync.gov -> PK.Longstreet2@mecklenburgcountync.gov
    { name: 'Stephen Longstreet (132929)', a: '15ef76da97e1395030aab2a3f153afec', b: 'a05af4e04781561050edcb94116d43cc', keep: 'b', retire: 'deactivate' },   // Stephen.Longstreet@mecklenburgcountync.gov -> PK.Longstreet2@mecklenburgcountync.gov
    { name: 'Amore Mccullough (132934)', a: 'e3eed69f972df110cc467d021153af48', b: 'e38edf20970b251008747da71153afec', keep: 'b', retire: 'deactivate' },   // Amore'.McCullough@mecklenburgcountync.gov -> Amore.McCullough@mecklenburgcountync.gov
    { name: 'Devin Mcneill (133061)', a: '0db775ae97313550cc467d021153afa3', b: 'b4547fb293289f100aae32d51bba1042', keep: 'b', retire: 'deactivate' },   // Devin.McNeill@mecklenburgcountync.gov -> Devin.Mcneill1@mecklenburgcountync.gov
    { name: 'Autumn Fuller (133297)', a: 'b90dd1e2970b311008747da71153afa7', b: '69edf14697faf15064a937671153afbf', keep: 'b', retire: 'deactivate' },   // 330df8526f43455293df8dd67f603877Autumn.Fuller2@mecklenburgcountyn -> Autumn.Fuller@mecklenburgcountync.gov
    { name: 'Grace Sagers (133649)', a: '134c28ee97504e9008747da71153afe5', b: 'b6a7c22347605b5050edcb94116d43e7', keep: 'b', retire: 'deactivate' },   // Grace.Sagers@mecklenburgcountync.gov -> Grace.Sagers1@mecklenburgcountync.gov
    { name: 'John Warlick (133720)', a: '45438b43971442d008747da71153afcf', b: '5989e53c978ea95064a937671153af22', keep: 'b', retire: 'deactivate' },   // c0a490d0e2cd4a2b8f3336ee3d9aa294Tommy.Warlick2@mecklenburgcountyn -> Tommy.Warlick@mecklenburgcountync.gov
    { name: 'Liz Paulino (133763)', a: 'f643147597a80e1064a937671153af8d', b: 'ab9847d597648a1008747da71153af82', keep: 'b', retire: 'deactivate' },   // Liz.Paulino2@mecklenburgcountync.gov -> Liz.Paulino@mecklenburgcountync.gov
    { name: 'Bryan Perez-Alvarado (133765)', a: '3243147597a80e1064a937671153af81', b: '239847d597648a1008747da71153af51', keep: 'b', retire: 'deactivate' },   // Bryan.PerezAlvarado2@mecklenburgcountync.gov -> Bryan.PerezAlvarado@mecklenburgcountync.gov
    { name: 'Lorna Robertson (133766)', a: 'ba4398b597a40e1008747da71153af05', b: '2f9847d597648a1008747da71153af69', keep: 'b', retire: 'deactivate' },   // Lorna.Robertson2@mecklenburgcountync.gov -> Lorna.Robertson@mecklenburgcountync.gov
    { name: 'Behrokh Ghazisaeidi (133768)', a: '724358b597a40e1008747da71153afed', b: 'a398cbd5976c8a1064a937671153afa4', keep: 'b', retire: 'deactivate' },   // f8c6a29e6c334c649c72ec8bb49e7b73Behi.Ghazisaeidi2@mecklenburgcoun -> Behi.Ghazisaeidi@mecklenburgcountync.gov
    { name: 'Behrokh Ghazisaeidi (133768)', a: '607ea3e697a4425008747da71153af85', b: 'a398cbd5976c8a1064a937671153afa4', keep: 'b', retire: 'deactivate' },   // f37d800e89954ee685ea2f06e9644ebcBehi.Ghazisaeidi2@mecklenburgcoun -> Behi.Ghazisaeidi@mecklenburgcountync.gov
    { name: 'Karin Mcknight (133771)', a: '7643147597a80e1064a937671153afa6', b: '6b98cbd5976c8a1064a937671153afb0', keep: 'b', retire: 'deactivate' },   // Karin.Mcknight2@mecklenburgcountync.gov -> Karin.Mcknight@mecklenburgcountync.gov
    { name: 'Alexis Torres (133772)', a: 'b243147597a80e1064a937671153af68', b: 'db98cbd5976c8a1064a937671153af97', keep: 'b', retire: 'deactivate' },   // f8a554bc8a494370b8709a2f47bd8653Alexis.Torres2@mecklenburgcountyn -> Alexis.Torres@mecklenburgcountync.gov
    { name: 'Carolyn Pearson (133906)', a: '65cdfa4497cdc25008747da71153af7a', b: '303a29fc978ea95064a937671153afef', keep: 'b', retire: 'deactivate' },   // 459ca6a7d5154e2396ab643c55700956Carolyn.Pearson2@mecklenburgcount -> Carolyn.Pearson@mecklenburgcountync.gov
    { name: 'Lavanya Gangadi (133911)', a: '1827c0209789c21064a937671153af27', b: 'a0d63b699701a19030aab2a3f153af43', keep: 'b', retire: 'deactivate' },   // Lacanya.Gangadi@mecklenburgcountync.gov -> Lavanya.Gangadi@mecklenburgcountync.gov
    { name: 'Jennifer Favors (133948)', a: '8a3ff9dc8399c21065c79b00feaad32c', b: '093ae5bd93e86e100aae32d51bba1061', keep: 'b', retire: 'deactivate' },   // Jennifer.Favors@mecklenburgcountync.gov -> Jennifer.Favors2@mecklenburgcountync.gov
    { name: 'Macen Campbell (134304)', a: 'b8ac841e936e02d045f3b1266aba1031', b: 'f874a6f747ab4f5050edcb94116d43a2', keep: 'b', retire: 'deactivate' },   // 3366508009ce46d4a6b743f6707d191aMacen.Campbell@mecklenburgcountyn -> Macen.Campbell@mecklenburgcountync.gov
    { name: 'Sharon Muhammad (134540)', a: '605a6d3c9706e55008747da71153afb3', b: 'f0f5103e836f865065c79b00feaad39c', keep: 'b', retire: 'deactivate' },   // a12ae7a0fb274b3aaab656a9dee61394Sharon.Muhammad@mecklenburgcounty -> Sharon.Muhammad@mecklenburgcountync.gov
    { name: 'Jamekia Hairston (134563)', a: 'f1607dda93abce1045f3b1266aba10f0', b: 'c2945b5a9712351064a937671153affd', keep: 'b', retire: 'deactivate' },   // Jamekia.Hairston2@mecklenburgcountync.gov -> Jamekia.Hairston@mecklenburgcountync.gov
    { name: 'Jeremy Barnette (134630)', a: '000c320f83b3c2d065c79b00feaad37e', b: '06ac0c4693532a100aae32d51bba10bd', keep: 'b', retire: 'deactivate' },   // Jeremy.Barnette@mecklenburgcountync.gov -> Jeremy.Barnette2@mecklenburgcountync.gov
    { name: 'Eric Waldron (134686)', a: 'e0e900c093d096100aae32d51bba10b6', b: 'a7e9a1bc978ea95064a937671153afe0', keep: 'b', retire: 'deactivate' },   // Eric.Waldron2@mecklenburgcountync.gov -> Eric.Waldron@mecklenburgcountync.gov
    { name: 'Emmanuel Burford (135814)', a: '8a56ae6b930b5a1045f3b1266aba10e6', b: '2661193947a412d050edcb94116d4385', keep: 'b', retire: 'deactivate' },   // Emmaniel.Burford@mecklenburgcountync.gov -> Emmanuel.Burford@mecklenburgcountync.gov
    { name: 'Casandra Urdi (135887)', a: '2d331ba9937396100aae32d51bba10e1', b: 'c436e1554773161050edcb94116d4394', keep: 'b', retire: 'deactivate' },   // 633cbdc20f124281b82a4e6a2592c9cfcurdi2@cmlibrary.org -> curdi@cmlibrary.org
    { name: 'Leta Calvert (135922)', a: 'c6bad040937716100aae32d51bba1099', b: '730a0b974750935450edcb94116d431f', keep: 'b', retire: 'deactivate' },   // Leta.Calvert2@mecklenburgcountync.gov -> Leta.Calvert1@mecklenburgcountync.gov
    { name: 'Kandi Peterson (135940)', a: '2df57f14c3667294828b8dd9d00131c7', b: '24059f7947731a1050edcb94116d4309', keep: 'b', retire: 'deactivate' },   // Kandi.Peterson@mecklenburgcountync.gov -> Danielle.Peterson@mecklenburgcountync.gov
    { name: 'Stephen Norman (136018)', a: 'b875f28147042e5050edcb94116d434f', b: '0393124f93e0a6100aae32d51bba109a', keep: 'b', retire: 'deactivate' },   // 68a56c28b51c41638377e9b729370539Stephen.Norman@mecklenburgcountyn -> Stephen.Norman2@mecklenburgcountync.gov
    { name: 'Kathy Brown (136104)', a: '90879bb247d8621450edcb94116d4330', b: 'b1fd38d34768575050edcb94116d4368', keep: 'b', retire: 'deactivate' },   // Kathy.Brown@mecklenburgcountync.gov -> Kathy.Brown1@mecklenburgcountync.gov
    { name: 'Owen Chepke (136347)', a: '151a00f047f7721050edcb94116d4330', b: '75ec272a935926500aae32d51bba1078', keep: 'b', retire: 'deactivate' },   // 81605fe180844e4b8f8cf2acbccb512cOwen.Chepke2@mecklenburgcountync. -> Owen.Chepke@mecklenburgcountync.gov
    { name: 'Kamea Fleming (136388)', a: 'ee10e2ec93e9e6100aae32d51bba105d', b: '68d23d0393cc12100aae32d51bba1039', keep: 'b', retire: 'deactivate' },   // Kamea.Fleming2@mecklenburgcountync.gov -> Kamea.Fleming@mecklenburgcountync.gov
    { name: 'Cindy Aguilar-Hernandez (136426)', a: 'ddf53f14c3667294828b8dd9d00131a9', b: 'c0c5bb4793a16a1045f3b1266aba106a', keep: 'b', retire: 'deactivate' },   // 42a98cc9be164bd9aeb6918d579eb89aCindy.AguilarHernandez2@mecklenbu -> Cindy.AguilarHernandez@mecklenburgcountync.gov
    { name: 'Kseniia Tykhonenko (136708)', a: '0a638c8393fb6e1045f3b1266aba105f', b: 'ecf295ad93f2a6500aae32d51bba1052', keep: 'b', retire: 'deactivate' },   // ktykhonenko@cmlibrary.org -> Kseniia.Tykhonenko@mecklenburgcountync.gov
    { name: 'Miriam De Godoy Warfield (137626)', a: 'd688946d4758c35450edcb94116d4356', b: 'd63ea480478d66d050edcb94116d433d', keep: 'b', retire: 'deactivate' },   // Miriam.DeGodoyWarfield2@mecklenburgcountync.gov -> Miriam.DeGodoyWarfield@mecklenburgcountync.gov
    { name: 'Tyler Robinson (137890)', a: 'd1405f4747af835050edcb94116d4351', b: 'd7d52c814701835050edcb94116d4398', keep: 'b', retire: 'deactivate' },   // 137890@mecktech.onmicrosoft.com -> Tyler.Robinson@mecklenburgcountync.gov
    { name: 'Darricka White (138270)', a: 'e41435a393728b5045f3b1266aba10e9', b: '7bd86d6ac39e0f90828b8dd9d00131a3', keep: 'b', retire: 'deactivate' },   // e6cefe81e53044e18615a2eb132809b5Darricka.White1@mecklenburgcounty -> Darricka.White@mecklenburgcountync.gov
    // PeopleSoft-created accounts WITH a User ID (old bug; created by admin ~01:00, no email): delete, keep the Entra account
    { name: 'Niya Allen (104812) PS-created', a: '439a332a938bcf500aae32d51bba10b1', b: '25bf0e3897bb9550cc467d021153af13', keep: 'b', retire: 'delete' },   // Niya.Allen (PS-created, no email) -> Niya.Douglas
    { name: 'Lillian Nakandi (126626) PS-created', a: 'b8dadca3c37a4750828b8dd9d0013197', b: '1640daf09733995030aab2a3f153af83', keep: 'b', retire: 'delete' },   // Lillian.Nakandi (PS-created, no email) -> Lillian.Bolhouse
    { name: 'Rosalba FalconSarmieto (138350) PS-created', a: '862eae00c30f8f50828b8dd9d001312e', b: '9c2b5644933e031445f3b1266aba1097', keep: 'b', retire: 'delete' }    // Rosalba.FalconSarmieto (PS-created typo) -> Rosalba.FalconSarmiento
];

// MOVE_ACCESS: move group memberships / direct roles to the kept account. Set false when the
// retired account is an OLD inactive account (its access is stale; don't grant it to the active one).
var MOVE_ACCESS = false;   // batch 3: old accounts' access is stale
// Activity/log tables: not re-pointed (history of who clicked what stays on the old record).
var NO_REPOINT = ['sys_ui_navigator_history', 'sys_ui_recent_selection', 'text_search', 'sys_push_request',
    'ua_app_usage', 'ua_ct_usage', 'ua_sp_usage', 'sp_log', 'sys_search_event', 'sys_search_autocomplete_query_event',
    'sys_query_string_log', 'sys_user_login_history', 'sys_user_role_history', 'sys_user_presence', 'cxs_relevant_doc', 'kb_use'];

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
        if (!isOwned && NO_REPOINT.indexOf(fd.t) > -1) return;
        var isAccess = (fd.t === 'sys_user_grmember' || fd.t === 'sys_user_has_role') && fd.f === 'user';
        if (isAccess && !MOVE_ACCESS) return;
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
        if (lo && lo > lk && oRec.getValue('active') == '1') {   // an already-inactive old account can't be the one they sign in with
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
                    // same Employee ID on the retired account: clear it so the PeopleSoft import
                    // and duplicate reports only see the kept account
                    if (r.getValue('u_employee_id') && r.getValue('u_employee_id') == keep.getValue('u_employee_id')) r.setValue('u_employee_id', '');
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
