export function starsPrice(quantity){
  if(!Number.isSafeInteger(quantity)||quantity<1||quantity>20000)throw Error('Укажи целое количество от 1 до 20 000 монет.');
  return Math.ceil(quantity/2);
}

export function verifyStarsPayment(order,payment,uid){
  if(!order||order.uid!==uid||payment.currency!=='XTR'||payment.total_amount!==order.stars){
    throw Error('Параметры платежа не совпали.');
  }
  return order;
}

export function starsCreditAction(order,charge){
  if(!charge)throw Error('Нет идентификатора платежа.');
  if(!order.charge)return 'credit';
  if(order.charge===charge)return 'duplicate';
  throw Error('Повторный платёж.');
}
