import React from 'react';

/** The moving picture behind the sign-in form. It is drawn once; only CSS moves it (transform and opacity), so an ordinary office PC keeps up. */

type Curve = number[]; // x,y of a start point, then three points for every bend, in the 1672 x 941 field of the page
const line = (c: Curve) => `M${c[0]} ${c[1]}C${c.slice(2).join(' ')}`;
const between = (a: Curve, b: Curve, t: number) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const band = (a: Curve, b: Curve) => {
  const back: number[] = [];
  for (let i = b.length - 2; i >= 0; i -= 2) back.push(b[i], b[i + 1]);
  return `${line(a)}L${back[0]} ${back[1]}C${back.slice(2).join(' ')}Z`;
};

/** A length of cloth: the band and the fine folds that run along it. */
function Cloth({ top, bottom, fill, folds = 9 }: { top: Curve; bottom: Curve; fill: string; folds?: number }) {
  return (
    <g fill="none">
      <path d={band(top, bottom)} fill={`url(#np-${fill})`} />
      {Array.from({ length: folds }, (_, i) => {
        const t = (i + 0.5) / folds;
        return <path key={i} d={line(between(top, bottom, t * t))} stroke="#fff" strokeWidth={i % 3 ? 1 : 2} opacity={0.2 * (1 - t) + 0.04} />;
      })}
      <path d={line(top)} stroke="#d9ffe9" strokeWidth={2} opacity={0.6} />
    </g>
  );
}

const Field = ({ className, children }: { className: string; children: React.ReactNode }) =>
  <svg className={`np-cloth ${className}`} viewBox="0 0 1672 941" preserveAspectRatio="none" aria-hidden>{children}</svg>;

/** Ways from the factory in Dhaka to the world, in the field of world.svg. */
const DHAKA = [744, 181];
const WAYS = [[274, 124], [486, 88], [475, 125], [885, 141], [917, 373], [538, 373]].map(([x, y]) => {
  const [a, b] = DHAKA;
  const top = Math.min(b, y) - Math.abs(a - x) * 0.22;
  // The same curve in ten steps for the light that travels along it: a moved layer costs the browser far less than a moved SVG shape
  const steps = Array.from({ length: 11 }, (_, i) => {
    const t = i / 10;
    const px = a + (x - a) * t, py = b * (1 - t) ** 2 + 2 * top * t * (1 - t) + y * t * t;
    return `${8 + i * 7}%{transform:translate(${(px / 10).toFixed(2)}%,${(py / 4.4).toFixed(2)}%)}`;
  });
  return { x, y, d: `M${a} ${b}Q${(a + x) / 2} ${top} ${x} ${y}`, steps: steps.join('') };
});
const TRAVEL = WAYS.map((w, i) => `@keyframes np-way-${i}{${w.steps}}`).join('');

/** Fixed places, so that the server and the browser draw the same. */
const PARTICLES = [[4, 84], [9, 31], [17, 62], [25, 12], [33, 90], [38, 44], [46, 8], [53, 74], [61, 28], [66, 92], [79, 6], [88, 95], [95, 40], [98, 70]];

export function Scene() {
  return (
    <div className="np-scene" aria-hidden>
      <i className="np-glow np-glow-blue" /><i className="np-glow np-glow-green" />
      <div className="np-view">
        <div className="np-photo"><img className="np-building" src="/branding/login/building.webp" alt="" width={1254} height={1254} fetchPriority="high" /></div>
        <div className="np-map">
          <img src="/branding/login/world.svg" alt="" width={1000} height={440} loading="lazy" />
          <svg viewBox="0 0 1000 440">
            {WAYS.map((w) => <g key={w.d}><path d={w.d} /><circle cx={w.x} cy={w.y} r={4} /></g>)}
            <circle cx={DHAKA[0]} cy={DHAKA[1]} r={6} />
          </svg>
          <style>{TRAVEL}</style>
          {WAYS.map((w, i) => <i key={i} className="np-goods" style={{ animationName: `np-way-${i}, np-blink`, animationDelay: `${i * -2.3}s` }} />)}
        </div>
      </div>
      <i className="np-light" />
      <Field className="np-cloth-a">
        <defs>
          <linearGradient id="np-green" x1="0" x2="1"><stop stopColor="#8be84f" /><stop offset=".45" stopColor="#2fa51f" /><stop offset="1" stopColor="#69d34b" /></linearGradient>
          <linearGradient id="np-blue" x1="0" x2="1" y2=".6"><stop stopColor="#075bea" /><stop offset=".4" stopColor="#082b5b" /><stop offset=".75" stopColor="#0750c8" /><stop offset="1" stopColor="#061a3a" /></linearGradient>
          <linearGradient id="np-deep" x1="0" x2="1" y2="1"><stop stopColor="#0a3f96" /><stop offset=".35" stopColor="#061a3a" /><stop offset=".7" stopColor="#0757d8" /><stop offset="1" stopColor="#061a3a" /></linearGradient>
          <linearGradient id="np-sky" x1="0" x2="1"><stop stopColor="#00a8ff" stopOpacity="0" /><stop offset=".6" stopColor="#00a8ff" stopOpacity=".55" /><stop offset="1" stopColor="#075bea" stopOpacity=".8" /></linearGradient>
        </defs>
        <Cloth fill="green" folds={11} top={[-60, 420, 110, 470, 250, 640, 520, 700, 760, 752, 930, 850, 1240, 900]} bottom={[-60, 590, 110, 590, 270, 700, 540, 735, 780, 770, 950, 880, 1240, 930]} />
        <g className="np-cloth-top">
          <Cloth fill="sky" top={[1290, 250, 1420, 250, 1540, 110, 1760, -40]} bottom={[1330, 280, 1480, 300, 1600, 190, 1760, 60]} />
          <Cloth fill="green" top={[1380, 205, 1500, 190, 1580, 60, 1760, -90]} bottom={[1420, 240, 1580, 250, 1660, 160, 1760, 70]} />
        </g>
      </Field>
      <Field className="np-cloth-b">
        <Cloth fill="blue" folds={12} top={[-60, 555, 130, 590, 290, 690, 540, 735, 800, 775, 960, 890, 1260, 960]} bottom={[-60, 1000, 200, 1000, 500, 1000, 700, 1000, 900, 1000, 1100, 1000, 1260, 1000]} />
        <Cloth fill="green" folds={9} top={[760, 790, 960, 800, 1120, 850, 1300, 895, 1470, 935, 1610, 870, 1740, 760]} bottom={[760, 794, 960, 840, 1120, 930, 1300, 960, 1480, 985, 1630, 950, 1740, 880]} />
      </Field>
      <Field className="np-cloth-c">
        <Cloth fill="deep" folds={12} top={[-60, 700, 160, 640, 330, 690, 620, 790, 860, 872, 1080, 925, 1300, 905, 1490, 885, 1640, 860, 1740, 820]} bottom={[-60, 1000, 200, 1000, 400, 1000, 620, 1000, 900, 1000, 1100, 1000, 1300, 1000, 1500, 1000, 1650, 1000, 1740, 1000]} />
        <Cloth fill="green" folds={7} top={[-60, 862, 60, 845, 180, 880, 290, 965]} bottom={[-60, 1000, 60, 1000, 180, 1000, 290, 1000]} />
      </Field>
      {PARTICLES.map(([x, y], i) => <i key={i} className="np-dot" style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${i * -1.7}s`, animationDuration: `${9 + (i % 5) * 2}s` }} />)}
    </div>
  );
}

/** "style." written as with a brush, and its underline. Drawn as shapes, so no extra font is loaded. */
export const Style = () => (
  <svg className="np-style" viewBox="-40 180 2160 1300" role="img" aria-label="style.">
    <path d="M442 602Q441 621 436 642Q430 662 422 678Q414 695 405 706Q396 717 388 717Q377 716 375 702Q375 699 378 692Q380 686 383 678Q386 670 388 662Q391 654 391 648Q391 634 384 624Q378 615 367 615Q327 615 306 665Q285 715 285 812Q285 822 286 824Q307 823 324 822Q340 822 356 822Q357 824 357 830Q357 839 353 843Q330 848 316 852Q303 855 296 858Q289 861 288 864Q286 868 286 874Q286 882 286 890Q287 898 287 910Q287 994 242 1045Q196 1096 115 1104Q101 1103 86 1096Q71 1089 58 1078Q44 1067 34 1054Q24 1040 20 1026Q20 988 36 954Q52 919 80 892Q107 866 144 850Q182 833 226 830Q226 805 221 781Q216 757 210 734Q205 712 200 690Q195 669 195 648Q195 621 206 594Q217 568 235 546Q253 523 277 507Q301 491 327 485Q338 488 356 502Q375 517 393 535Q411 553 425 572Q439 590 442 602ZM112 1058Q136 1048 158 1029Q179 1010 195 986Q211 962 220 935Q230 908 230 882Q210 885 186 900Q162 916 141 938Q120 959 106 982Q92 1005 92 1022Q92 1044 112 1058ZM502 617Q497 611 493 592Q489 572 489 558Q515 560 539 562Q563 563 583 564Q598 534 616 504Q633 475 650 450Q666 426 680 409Q695 392 703 387Q713 387 728 390Q744 394 760 400Q776 405 789 411Q802 417 807 423Q777 461 756 494Q734 526 709 568Q729 568 750 567Q770 566 791 564Q796 569 799 576Q802 584 802 592Q753 610 683 612Q658 660 638 708Q619 755 606 799Q592 843 584 882Q577 921 577 952Q577 996 610 1001Q640 997 667 986Q694 975 715 958Q721 967 722 973Q716 982 702 994Q687 1006 670 1018Q653 1029 637 1037Q621 1045 613 1046Q588 1045 563 1035Q538 1025 518 1010Q497 995 484 976Q471 958 471 940Q471 916 478 880Q484 843 496 800Q508 757 524 710Q540 663 559 617ZM1171 845Q1148 918 1125 978Q1102 1038 1076 1088Q1050 1139 1020 1182Q990 1224 954 1262Q908 1310 859 1336Q810 1361 761 1361Q736 1361 712 1356Q687 1350 666 1340Q644 1331 628 1318Q611 1306 604 1292Q604 1280 618 1271Q630 1282 638 1288Q646 1294 654 1298Q661 1302 670 1303Q678 1304 689 1304Q746 1304 800 1270Q855 1237 904 1176Q952 1114 992 1026Q1032 939 1060 831Q1047 851 1028 880Q1009 909 986 938Q963 966 938 989Q914 1012 891 1020Q875 1019 858 1014Q840 1008 824 998Q809 988 797 974Q785 960 781 942Q781 913 783 896Q785 878 790 857Q799 819 816 771Q834 723 858 676Q881 630 910 590Q938 549 969 526Q977 526 989 528Q1001 529 1014 533Q1027 537 1039 542Q1051 548 1060 557Q1049 567 1012 624Q975 681 930 788Q925 799 918 820Q911 841 904 864Q898 887 893 909Q888 931 888 944Q888 952 890 956Q893 960 895 962Q913 959 943 932Q973 906 1011 850Q1035 814 1055 778Q1075 743 1094 707Q1114 671 1135 633Q1156 595 1180 555Q1193 555 1208 558Q1223 561 1237 566Q1251 570 1262 576Q1272 581 1277 587Q1246 653 1219 716Q1192 779 1171 845ZM1283 936Q1283 892 1304 812Q1325 733 1363 627Q1425 458 1480 346Q1534 233 1586 170Q1598 172 1616 180Q1633 188 1650 198Q1667 207 1680 217Q1694 227 1698 233Q1620 325 1561 431Q1502 537 1453 674Q1411 792 1389 886Q1367 981 1367 1044Q1367 1061 1367 1065Q1367 1069 1368 1073Q1354 1071 1344 1066Q1334 1061 1331 1054Q1329 1049 1320 1040Q1311 1030 1304 1025Q1295 1019 1289 994Q1283 968 1283 936ZM1878 586Q1874 648 1856 692Q1838 737 1804 770Q1771 804 1723 831Q1675 858 1611 883Q1611 889 1610 896Q1610 902 1610 909Q1610 922 1612 936Q1614 950 1619 962Q1624 974 1633 982Q1642 989 1656 989Q1683 989 1709 977Q1735 965 1758 948Q1782 930 1802 910Q1823 889 1839 872Q1849 881 1856 889Q1811 949 1758 988Q1704 1028 1656 1039Q1587 1031 1548 988Q1510 946 1510 886Q1510 845 1522 802Q1533 760 1554 720Q1574 681 1602 646Q1629 611 1660 585Q1692 559 1726 544Q1759 529 1792 529Q1838 535 1878 586ZM1809 619Q1782 623 1753 641Q1724 659 1698 689Q1673 719 1652 759Q1631 799 1619 845Q1699 805 1752 746Q1805 688 1809 619ZM1952 1038Q1936 1036 1918 1024Q1901 1013 1896 999Q1896 987 1900 968Q1903 949 1908 930Q1913 910 1918 892Q1923 875 1925 866Q1937 866 1956 872Q1974 878 1994 888Q2013 899 2030 912Q2048 926 2057 940Q2048 960 2034 978Q2020 996 2004 1010Q1989 1023 1975 1030Q1961 1038 1952 1038Z" />
    <path className="np-swash" pathLength={1} d="M-10 1400C420 1230 1100 1130 1960 1160" />
  </svg>
);
