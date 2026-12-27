package com.financeflow.transaction.exception;

import com.financeflow.transaction.model.MoneyRefusal;

import lombok.Getter;

@Getter
public class MoneyRefusedException extends RuntimeException {
    private final MoneyRefusal refusal;

    public MoneyRefusedException(MoneyRefusal refusal) {
        super(refusal.getMessage());
        this.refusal = refusal;
    }
}
