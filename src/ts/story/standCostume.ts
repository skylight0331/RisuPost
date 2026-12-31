export const clothes = {
    suit: ['정장', 'Suit'],
    uniform: ['제복', 'Uniform'],
    medic: ['의료복', 'Medical coat'],
    hoodie: ['후드', 'Hoodie'],
    apron: ['앞치마', 'Apron'],
    cloak: ['망토', 'Cloak'],
    jacket: ['작업복', 'Work jacket']
} satisfies Record<string, [string, string]>
export type Clothes = keyof typeof clothes
export function clothing(name: string): Clothes {
    const role = name
        .trim()
        .replace(/[\s#\-·_]*\d+$/u, '')
        .trim()
    if (
        /^(차장|역무원|역장|기장|선장|기관사|경찰(?:관)?|순경|경비대장)$|^(?:conductor|captain|pilot|officer|stationmaster)\b|(?:車掌|駅員|警官)$/iu.test(
            role
        )
    )
        return 'uniform'
    if (
        /^(?:의사|선생님\(의사\)|주치의|약사|외과의|연구원|간호사|의료진|박사)$|^(?:doctor|nurse|surgeon|chemist)\b|(?:医師|看護師)$/iu.test(
            role
        )
    )
        return 'medic'
    if (
        /(?:마법사|신관|수도사|여행자|정령사|모험가|용사|현자|연금술사|마녀|魔術師|魔女|旅人)$|^(?:witch|sorcerer|wizard|adventurer|hermit)\b/iu.test(
            role
        )
    )
        return 'cloak'
    if (
        /^(?:요리사|주인장|바리스타|제빵사|종업원|바텐더|카페 직원|웨이터|웨이트리스|점원|셰프|빵집 주인|店員)$|^(?:barista|chef|waiter|waitress|bartender)\b/iu.test(
            role
        )
    )
        return 'apron'
    if (
        /^(?:정비사|현장 소장|경비원|용접공|배달원|택배기사|기사님|작업자|구조대원|소방관|整備士)$|^(?:mechanic|engineer|courier)\b/iu.test(
            role
        )
    )
        return 'jacket'
    if (
        /^(?:친구|동생|행인|청년|소녀|소년|학생|남학생|여학생|지나가던 사람|少年|少女)$|^(?:friend|passerby|student)\b/iu.test(
            role
        )
    )
        return 'hoodie'
    return 'suit'
}
