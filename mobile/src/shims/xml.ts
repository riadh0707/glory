/**
 * Petit lecteur XML, suffisant pour les réponses SOAP de la machine Glory
 * (éléments, attributs, texte, entités, CDATA). Fonctionne partout (appli
 * Android et Node pour les tests), sans dépendre de DOMParser.
 */

export interface XmlNode {
  /** Nom tel qu'écrit, préfixe compris (ex. « n:Piece »). */
  name: string;
  attrs: Array<[string, string]>;
  children: XmlNode[];
  text: string;
}

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (m, e: string) => {
    if (e[0] === "#") return String.fromCodePoint(e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENTITIES[e] ?? m;
  });
}

export function escapeXml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

export function localName(qname: string): string {
  const i = qname.indexOf(":");
  return i < 0 ? qname : qname.slice(i + 1);
}

export function parseXml(xml: string): XmlNode {
  const root: XmlNode = { name: "#document", attrs: [], children: [], text: "" };
  const stack: XmlNode[] = [root];
  let i = 0;
  const n = xml.length;
  while (i < n) {
    const lt = xml.indexOf("<", i);
    if (lt < 0) {
      stack[stack.length - 1].text += decodeEntities(xml.slice(i));
      break;
    }
    if (lt > i) stack[stack.length - 1].text += decodeEntities(xml.slice(i, lt));
    if (xml.startsWith("<!--", lt)) {
      const end = xml.indexOf("-->", lt + 4);
      i = end < 0 ? n : end + 3;
    } else if (xml.startsWith("<![CDATA[", lt)) {
      const end = xml.indexOf("]]>", lt + 9);
      stack[stack.length - 1].text += xml.slice(lt + 9, end < 0 ? n : end);
      i = end < 0 ? n : end + 3;
    } else if (xml[lt + 1] === "?" || xml[lt + 1] === "!") {
      const end = xml.indexOf(">", lt);
      i = end < 0 ? n : end + 1;
    } else if (xml[lt + 1] === "/") {
      const end = xml.indexOf(">", lt);
      const name = xml.slice(lt + 2, end).trim();
      // Fermeture : on remonte jusqu'à l'élément du même nom (tolère un XML mal imbriqué).
      for (let k = stack.length - 1; k > 0; k--) {
        if (stack[k].name === name) {
          stack.length = k;
          break;
        }
      }
      i = end < 0 ? n : end + 1;
    } else {
      // Balise ouvrante : nom, attributs (valeurs entre guillemets simples ou doubles).
      let j = lt + 1;
      while (j < n && !/[\s/>]/.test(xml[j])) j++;
      const node: XmlNode = { name: xml.slice(lt + 1, j), attrs: [], children: [], text: "" };
      const attrRe = /\s*([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')|\s*(\/?)>/y;
      attrRe.lastIndex = j;
      let selfClose = false;
      for (;;) {
        const m = attrRe.exec(xml);
        if (!m) {
          // Fin de balise mal formée : on saute au prochain « > ».
          const end = xml.indexOf(">", attrRe.lastIndex);
          selfClose = xml[end - 1] === "/";
          j = end < 0 ? n : end + 1;
          break;
        }
        if (m[1] !== undefined) {
          node.attrs.push([m[1], decodeEntities(m[3] ?? m[4] ?? "")]);
        } else {
          selfClose = m[5] === "/";
          j = attrRe.lastIndex;
          break;
        }
      }
      stack[stack.length - 1].children.push(node);
      if (!selfClose) stack.push(node);
      i = j;
    }
  }
  return root;
}
